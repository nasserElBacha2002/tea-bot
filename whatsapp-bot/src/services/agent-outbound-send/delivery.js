import { randomUUID } from 'node:crypto';
import conversationMessageRepository from '../../repositories/conversation-message.repository.js';
import attachmentRepository from '../../repositories/conversation-message-attachment.repository.js';
import twilioMessageDeliveryService from '../twilio-message-delivery.service.js';
import { mapMessagePublic } from '../../utils/conversation-inbox.mapper.js';
import { buildTwilioMediaUrlForStoredObject } from '../outbound-agent-media.service.js';
import { OUTBOUND_DELIVERY_STATES } from './constants.js';
import { appError, twilioOutcomeFromError } from './helpers.js';

function confirmedReplay(liveMessage, attachmentRows, conversation) {
  return {
    ok: true,
    idempotent: true,
    deliveryState: OUTBOUND_DELIVERY_STATES.CONFIRMED,
    mappedMessage: mapMessagePublic(liveMessage, { attachments: attachmentRows }),
    conversation,
    notify: false,
  };
}

async function replayIfAlreadyConfirmed(liveMessage, attachmentRows, conversation) {
  const deliveryState = liveMessage?.metadataJson?.outboundDelivery?.state;
  if (!(liveMessage?.providerMessageId || deliveryState === OUTBOUND_DELIVERY_STATES.CONFIRMED)) {
    return null;
  }
  if (liveMessage?.providerMessageId) {
    await twilioMessageDeliveryService.syncDeliveryAfterOutboundLink(liveMessage);
  }
  return confirmedReplay(liveMessage, attachmentRows, conversation);
}

function assertNotUncertain(deliveryState, messageId) {
  if (deliveryState !== OUTBOUND_DELIVERY_STATES.UNCERTAIN) return;
  throw appError(
    'OUTBOUND_UNCERTAIN',
    'El envío quedó en estado incierto. No se reintenta automáticamente.',
    409,
    { messageId },
  );
}

async function confirmLocally(persisted, attachmentRows, finalizeDelivery) {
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

async function replayIfLeaseLost(persisted, attachmentRows) {
  const refreshed = await conversationMessageRepository.findById(persisted.message.id);
  const refreshState = refreshed?.metadataJson?.outboundDelivery?.state;
  assertNotUncertain(refreshState, persisted.message.id);
  if (refreshed?.providerMessageId || refreshState === OUTBOUND_DELIVERY_STATES.CONFIRMED) {
    if (refreshed?.providerMessageId) {
      await twilioMessageDeliveryService.syncDeliveryAfterOutboundLink(refreshed);
    }
    const attachments = attachmentRows.length
      ? attachmentRows
      : await attachmentRepository.findByMessageId(persisted.message.id);
    return confirmedReplay(refreshed, attachments, persisted.conversation);
  }
  throw appError(
    'OUTBOUND_IN_PROGRESS',
    'Otro envío con el mismo identificador está en curso.',
    409,
    { messageId: persisted.message.id },
  );
}

function mediaUrlForAttachment(attachmentRow) {
  if (!(attachmentRow?.storageKey && attachmentRow?.mimeType)) return null;
  return buildTwilioMediaUrlForStoredObject(
    attachmentRow.storageKey,
    attachmentRow.mimeType,
    attachmentRow.originalName,
  );
}

async function sendTwilioOrFail({
  ctx,
  persisted,
  trimmedBody,
  mediaUrl,
  mappedPending,
  finalizeDelivery,
}) {
  try {
    const providerMessageId = await callTwilioSafe(ctx, trimmedBody, mediaUrl);
    return { providerMessageId };
  } catch (twilioError) {
    const outcome = twilioOutcomeFromError(twilioError);
    const error = {
      code: twilioError.code || twilioError.apiError || 'TWILIO_SEND_FAILED',
      message: twilioError.apiMessage || twilioError.message,
      retryable: outcome.retryable,
    };
    await finalizeDelivery(persisted.message.id, {
      providerMessageId: null,
      state: outcome.state,
      error: error.message,
    });
    return {
      failed: {
        ok: false,
        idempotent: !persisted.created,
        deliveryState: outcome.state,
        mappedMessage: mappedPending,
        conversation: persisted.conversation,
        notify: false,
        error,
      },
    };
  }
}

async function callTwilioSafe(ctx, trimmedBody, mediaUrl) {
  return ctx.callTwilio(ctx.conversation.phoneNumber, {
    body: trimmedBody,
    mediaUrl,
  });
}

async function finalizeSuccessfulSend(persisted, providerMessageId, attachmentRows, finalizeDelivery) {
  try {
    const confirmed = await finalizeDelivery(persisted.message.id, {
      providerMessageId,
      state: OUTBOUND_DELIVERY_STATES.CONFIRMED,
    });
    return {
      ok: true,
      idempotent: !persisted.created,
      deliveryState: OUTBOUND_DELIVERY_STATES.CONFIRMED,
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
      // Preserve the uncertain delivery outcome if its secondary status write also fails.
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
  const liveMessage = await conversationMessageRepository.findById(persisted.message.id);
  const deliveryState = liveMessage?.metadataJson?.outboundDelivery?.state;
  const already = await replayIfAlreadyConfirmed(liveMessage, attachmentRows, persisted.conversation);
  if (already) return already;
  assertNotUncertain(deliveryState, liveMessage.id);

  const mappedPending = mapMessagePublic(liveMessage, { attachments: attachmentRows });
  const isSeed = await isSeedConversation(ctx.conversation.id);
  if (!shouldCallTwilio(ctx.conversation, isSeed)) {
    return confirmLocally(persisted, attachmentRows, finalizeDelivery);
  }

  const acquired = await acquireDispatchLease(persisted.message.id, randomUUID());
  if (!acquired) return replayIfLeaseLost(persisted, attachmentRows);

  const sendResult = await sendTwilioOrFail({
    ctx: { ...ctx, callTwilio },
    persisted,
    trimmedBody,
    mediaUrl: mediaUrlForAttachment(persisted.attachmentRow),
    mappedPending,
    finalizeDelivery,
  });
  if (sendResult.failed) return sendResult.failed;
  return finalizeSuccessfulSend(
    persisted,
    sendResult.providerMessageId,
    attachmentRows,
    finalizeDelivery,
  );
}
