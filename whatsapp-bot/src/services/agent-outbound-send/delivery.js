import { randomUUID } from 'node:crypto';
import conversationMessageRepository from '../../repositories/conversation-message.repository.js';
import attachmentRepository from '../../repositories/conversation-message-attachment.repository.js';
import twilioMessageDeliveryService from '../twilio-message-delivery.service.js';
import { mapMessagePublic } from '../../utils/conversation-inbox.mapper.js';
import { buildTwilioMediaUrlForStoredObject } from '../outbound-agent-media.service.js';
import { OUTBOUND_DELIVERY_STATES } from './constants.js';
import { appError, twilioOutcomeFromError } from './helpers.js';

/**
 * @param {object} deps
 * @param {object} deps.ctx
 * @param {object} deps.persisted
 * @param {string} deps.trimmedBody
 * @param {(conversationId: string) => Promise<boolean>} deps.isSeedConversation
 * @param {(conversation: object, isSeed: boolean) => boolean} deps.shouldCallTwilio
 * @param {(phone: string, payload: object) => Promise<string>} deps.callTwilio
 * @param {(messageId: string, patch: object) => Promise<object>} deps.finalizeDelivery
 * @param {(messageId: string, workerId: string) => Promise<boolean>} deps.acquireDispatchLease
 */
export async function deliverReservedMessage(deps) {
  const {
    ctx,
    persisted,
    trimmedBody,
    isSeedConversation,
    shouldCallTwilio,
    callTwilio,
    finalizeDelivery,
    acquireDispatchLease,
  } = deps;
  const attachmentRows = persisted.attachmentRow ? [persisted.attachmentRow] : [];
  let liveMessage = await conversationMessageRepository.findById(persisted.message.id);
  const deliveryState = liveMessage?.metadataJson?.outboundDelivery?.state;
  if (liveMessage?.providerMessageId || deliveryState === OUTBOUND_DELIVERY_STATES.CONFIRMED) {
    if (liveMessage?.providerMessageId) {
      await twilioMessageDeliveryService.syncDeliveryAfterOutboundLink(liveMessage);
    }
    return {
      ok: true,
      idempotent: true,
      deliveryState: OUTBOUND_DELIVERY_STATES.CONFIRMED,
      mappedMessage: mapMessagePublic(liveMessage, { attachments: attachmentRows }),
      conversation: persisted.conversation,
      notify: false,
    };
  }
  if (deliveryState === OUTBOUND_DELIVERY_STATES.UNCERTAIN) {
    throw appError(
      'OUTBOUND_UNCERTAIN',
      'El envío quedó en estado incierto. No se reintenta automáticamente.',
      409,
      { messageId: liveMessage.id },
    );
  }

  const mappedPending = mapMessagePublic(liveMessage, { attachments: attachmentRows });

  const isSeed = await isSeedConversation(ctx.conversation.id);
  if (!shouldCallTwilio(ctx.conversation, isSeed)) {
    const confirmed = await finalizeDelivery(persisted.message.id, {
      providerMessageId: null,
      state: OUTBOUND_DELIVERY_STATES.CONFIRMED,
    });
    return {
      ok: true,
      idempotent: !persisted.created,
      deliveryState: OUTBOUND_DELIVERY_STATES.CONFIRMED,
      mappedMessage: mapMessagePublic(confirmed, { attachments: attachmentRows }),
      conversation: persisted.conversation,
      notify: persisted.created,
    };
  }

  const workerId = randomUUID();
  const acquired = await acquireDispatchLease(persisted.message.id, workerId);
  if (!acquired) {
    const refreshed = await conversationMessageRepository.findById(persisted.message.id);
    const refreshState = refreshed?.metadataJson?.outboundDelivery?.state;
    if (refreshState === OUTBOUND_DELIVERY_STATES.UNCERTAIN) {
      throw appError(
        'OUTBOUND_UNCERTAIN',
        'El envío quedó en estado incierto. No se reintenta automáticamente.',
        409,
        { messageId: persisted.message.id },
      );
    }
    if (refreshed?.providerMessageId || refreshState === OUTBOUND_DELIVERY_STATES.CONFIRMED) {
      if (refreshed?.providerMessageId) {
        await twilioMessageDeliveryService.syncDeliveryAfterOutboundLink(refreshed);
      }
      const attachments = attachmentRows.length
        ? attachmentRows
        : await attachmentRepository.findByMessageId(persisted.message.id);
      return {
        ok: true,
        idempotent: true,
        deliveryState: OUTBOUND_DELIVERY_STATES.CONFIRMED,
        mappedMessage: mapMessagePublic(refreshed, { attachments }),
        conversation: persisted.conversation,
        notify: false,
      };
    }
    throw appError(
      'OUTBOUND_IN_PROGRESS',
      'Otro envío con el mismo identificador está en curso.',
      409,
      { messageId: persisted.message.id },
    );
  }

  let mediaUrl = null;
  const attachmentRow = persisted.attachmentRow;
  if (attachmentRow?.storageKey && attachmentRow?.mimeType) {
    mediaUrl = buildTwilioMediaUrlForStoredObject(
      attachmentRow.storageKey,
      attachmentRow.mimeType,
      attachmentRow.originalName,
    );
  }

  let providerMessageId = null;
  let nextDeliveryState = OUTBOUND_DELIVERY_STATES.CONFIRMED;
  let error = null;
  try {
    providerMessageId = await callTwilio(ctx.conversation.phoneNumber, {
      body: trimmedBody,
      mediaUrl,
    });
  } catch (twilioError) {
    const outcome = twilioOutcomeFromError(twilioError);
    nextDeliveryState = outcome.state;
    error = {
      code: twilioError.code || twilioError.apiError || 'TWILIO_SEND_FAILED',
      message: twilioError.apiMessage || twilioError.message,
      retryable: outcome.retryable,
    };
    await finalizeDelivery(persisted.message.id, {
      providerMessageId: null,
      state: nextDeliveryState,
      error: error.message,
    });
    return {
      ok: false,
      idempotent: !persisted.created,
      deliveryState: nextDeliveryState,
      mappedMessage: mappedPending,
      conversation: persisted.conversation,
      notify: false,
      error,
    };
  }

  try {
    const confirmed = await finalizeDelivery(persisted.message.id, {
      providerMessageId,
      state: nextDeliveryState,
    });
    return {
      ok: true,
      idempotent: !persisted.created,
      deliveryState: nextDeliveryState,
      mappedMessage: mapMessagePublic(confirmed, { attachments: attachmentRows }),
      conversation: persisted.conversation,
      notify: true,
    };
  } catch (finalizeError) {
    try {
      await finalizeDelivery(persisted.message.id, {
        providerMessageId,
        state: OUTBOUND_DELIVERY_STATES.UNCERTAIN,
        error: finalizeError.message || 'finalize_failed',
      });
    } catch (markError) {
      console.warn(`[outbound] failed to mark uncertain: ${markError?.message || markError}`);
    }
    throw appError(
      'OUTBOUND_UNCERTAIN',
      'El envío quedó en estado incierto. No se reintenta automáticamente.',
      409,
      { messageId: persisted.message.id, providerMessageId },
    );
  }
}