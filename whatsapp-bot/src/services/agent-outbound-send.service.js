import conversationRepository from '../repositories/conversation.repository.js';
import conversationMessageRepository from '../repositories/conversation-message.repository.js';
import attachmentRepository from '../repositories/conversation-message-attachment.repository.js';
import twilioWhatsAppService from './twilio-whatsapp.service.js';
import { withTransaction } from '../db/index.js';
import conversationOperationRequestRepository from '../repositories/conversation-operation-request.repository.js';
import { agentsMatch } from '../utils/agent-identity.js';
import { mapConversationPublic, mapMessagePublic } from '../utils/conversation-inbox.mapper.js';
import { notifyConversationMessageCreated } from '../realtime/conversation-live.notify.js';
import twilioMessageDeliveryService from './twilio-message-delivery.service.js';
import {
  buildTwilioMediaUrlForStoredObject,
  discardStoredOutboundAttachment,
  parseAgentOutboundAttachment,
  storePreparedOutboundAttachment,
} from './outbound-agent-media.service.js';
import { OUTBOUND_DELIVERY_STATES } from './agent-outbound-send/constants.js';
import {
  AGENT_SEND_OPERATION,
  appError,
  expireStaleOutboundDispatchLeases,
  findAgentSendOperation,
  hashAgentSendPayload,
  insertAgentSendOperation,
  isUniqueViolation,
  loadMessageForClientRequest,
  mapPublicResult,
  maxOutboundBatchSize,
  normalizeClientRequestId,
  outboundDeliveryMeta,
  tryAcquireOutboundDispatchLease,
  twilioOutcomeFromError,
} from './agent-outbound-send/helpers.js';
import { deliverReservedMessage } from './agent-outbound-send/delivery.js';
import {
  findReservedOutbound,
  guardUncertainOrConflict,
  loadSuccessfulReplay,
  persistReservedOutbound,
  reserveOperation,
} from './agent-outbound-send/reservation.js';

export { OUTBOUND_DELIVERY_STATES } from './agent-outbound-send/constants.js';
export {
  maxOutboundBatchSize,
  hashAgentSendPayload,
  twilioOutcomeFromError,
  expireStaleOutboundDispatchLeases,
  tryAcquireOutboundDispatchLease,
} from './agent-outbound-send/helpers.js';

class AgentOutboundSendService {
  async sendSingleItem(ctx, {
    body = '',
    attachment = null,
    clientRequestId = null,
    includeBody = true,
    batchClientRequestId = null,
  } = {}) {
    const trimmedBody = includeBody ? String(body || '').trim() : '';
    const preparedAttachment = attachment ? parseAgentOutboundAttachment(attachment) : null;
    if (!trimmedBody && !preparedAttachment) {
      throw appError('EMPTY_BODY', 'El mensaje no puede estar vacío', 400);
    }
    const normalizedRequestId = normalizeClientRequestId(clientRequestId);
    if (!normalizedRequestId) {
      throw appError('CLIENT_REQUEST_ID_REQUIRED', 'clientRequestId es obligatorio para envíos con adjunto', 400);
    }
    const requestHash = hashAgentSendPayload({
      body: trimmedBody,
      attachmentSha256: preparedAttachment?.sha256 || '',
    });

    const replay = await this._loadSuccessfulReplay(ctx, normalizedRequestId, requestHash);
    if (replay) {
      return {
        ok: true,
        message: replay.message,
        conversation: replay.conversation,
        idempotent: true,
        error: null,
        deliveryState: OUTBOUND_DELIVERY_STATES.CONFIRMED,
      };
    }

    await this._guardUncertainOrConflict(ctx, normalizedRequestId, requestHash);

    let stagedStorage = null;
    const preReserved = await this._findReservedOutbound(ctx, normalizedRequestId, requestHash);

    let persisted;
    if (preReserved) {
      persisted = preReserved;
    } else {
      if (preparedAttachment) {
        stagedStorage = await storePreparedOutboundAttachment(preparedAttachment);
      }
      try {
        persisted = await this._persistReservedOutbound(ctx, {
          clientRequestId: normalizedRequestId,
          batchClientRequestId,
          requestHash,
          trimmedBody,
          includeBody,
          preparedAttachment,
          stagedStorage,
          provider: ctx.conversation.provider,
        });
      } catch (error) {
        if (stagedStorage) {
          await discardStoredOutboundAttachment(stagedStorage.root, stagedStorage.storageKey);
        }
        throw error;
      }
      if (stagedStorage && !persisted.created) {
        await discardStoredOutboundAttachment(stagedStorage.root, stagedStorage.storageKey);
        stagedStorage = null;
      }
    }

    const twilioBody = persisted.message?.metadataJson?.outboundDelivery?.includeBody
      ? String(persisted.message.body || '').trim()
      : trimmedBody;

    const deliver = await this._deliverReservedMessage(ctx, persisted, {
      trimmedBody: twilioBody,
    });

    if (deliver.notify) {
      notifyConversationMessageCreated(deliver.conversation, deliver.mappedMessage);
    }

    return {
      ok: deliver.ok,
      message: deliver.mappedMessage,
      conversation: mapConversationPublic(deliver.conversation),
      idempotent: deliver.idempotent,
      error: deliver.error || null,
      deliveryState: deliver.deliveryState,
    };
  }

  async sendBatch(ctx, { body = '', attachments = [], batchClientRequestId = null } = {}) {
    const items = Array.isArray(attachments) ? attachments : [];
    if (!items.length) {
      throw appError('EMPTY_BATCH', 'No hay archivos para enviar', 400);
    }
    if (items.length > maxOutboundBatchSize()) {
      throw appError('BATCH_TOO_LARGE', `Máximo ${maxOutboundBatchSize()} archivos por envío`, 400);
    }

    const trimmedBody = String(body || '').trim();
    const normalizedBatchId = normalizeClientRequestId(batchClientRequestId) || null;
    const results = [];
    let lastConversation = ctx.conversation;

    for (let index = 0; index < items.length; index += 1) {
      const item = items[index] || {};
      const clientRequestId = normalizeClientRequestId(item.clientRequestId);
      if (!clientRequestId) {
        results.push({
          clientRequestId: null,
          ok: false,
          error: { code: 'CLIENT_REQUEST_ID_REQUIRED', message: 'clientRequestId es obligatorio por archivo' },
        });
        continue;
      }
      try {
        const itemIncludeBody = item.includeBody === true || (
          item.includeBody !== false && index === 0
        );
        const result = await this.sendSingleItem(ctx, {
          body: trimmedBody,
          attachment: item,
          clientRequestId,
          includeBody: itemIncludeBody,
          batchClientRequestId: normalizedBatchId,
        });
        lastConversation = result.conversation || lastConversation;
        results.push({
          clientRequestId,
          ok: result.ok,
          message: result.message,
          idempotent: result.idempotent,
          deliveryState: result.deliveryState,
          error: result.error,
        });
      } catch (error) {
        results.push({
          clientRequestId,
          ok: false,
          error: {
            code: error.code || error.apiError || 'SEND_FAILED',
            message: error.apiMessage || error.message,
          },
        });
      }
    }

    const successCount = results.filter((row) => row.ok).length;
    return {
      results,
      partial: successCount > 0 && successCount < results.length,
      allSucceeded: successCount === results.length,
      conversation: mapConversationPublic(lastConversation),
    };
  }

  /**
   * @param {object} ctx
   * @param {{ body?: string, clientRequestId?: string | null }} [input]
   */
  async sendTextOnly(ctx, input = {}) {
    const { body, clientRequestId = null } = input;
    const trimmed = String(body || '').trim();
    if (!trimmed) throw appError('EMPTY_BODY', 'El mensaje no puede estar vacío', 400);
    const normalizedRequestId = normalizeClientRequestId(clientRequestId);
    if (normalizedRequestId) {
      const result = await this.sendSingleItem(ctx, {
        body: trimmed,
        clientRequestId: normalizedRequestId,
        includeBody: true,
      });
      if (!result.ok) {
        throw appError(
          result.error?.code || 'TWILIO_SEND_FAILED',
          result.error?.message || 'No se pudo enviar el mensaje.',
          502,
        );
      }
      return {
        message: result.message,
        conversation: result.conversation,
        idempotent: result.idempotent,
      };
    }
    return this._sendTextWithoutOperation(ctx, trimmed);
  }

  async _sendTextWithoutOperation(ctx, trimmed) {
    let persisted;
    persisted = {
      message: await conversationMessageRepository.createMessage({
        conversationId: ctx.conversation.id,
        direction: 'outbound',
        senderType: 'agent',
        body: trimmed,
        provider: ctx.conversation.provider,
        providerMessageId: null,
        metadataJson: {
          generatedBy: 'agent_inbox',
          agentId: ctx.actorAgentId,
          outboundDelivery: { state: OUTBOUND_DELIVERY_STATES.PENDING, includeBody: true },
        },
      }),
      attachmentRow: null,
      conversation: ctx.conversation,
      created: true,
    };
    const deliver = await this._deliverReservedMessage(ctx, persisted, { trimmedBody: trimmed });
    if (deliver.notify) {
      notifyConversationMessageCreated(deliver.conversation, deliver.mappedMessage);
    }
    return {
      message: deliver.mappedMessage,
      conversation: mapConversationPublic(deliver.conversation),
      idempotent: deliver.idempotent,
    };
  }

  async _guardUncertainOrConflict(ctx, clientRequestId, requestHash) {
    return guardUncertainOrConflict(ctx, clientRequestId, requestHash);
  }

  async _loadSuccessfulReplay(ctx, clientRequestId, requestHash) {
    return loadSuccessfulReplay(ctx, clientRequestId, requestHash);
  }

  async _findReservedOutbound(ctx, clientRequestId, requestHash) {
    return findReservedOutbound(ctx, clientRequestId, requestHash);
  }

  async _persistReservedOutbound(ctx, input) {
    return persistReservedOutbound(ctx, input);
  }

  async _reserveOperation(ctx, input, options = {}) {
    return reserveOperation(ctx, input, options);
  }

  async _deliverReservedMessage(ctx, persisted, { trimmedBody }) {
    return deliverReservedMessage({
      ctx,
      persisted,
      trimmedBody,
      isSeedConversation: (id) => this._isSeedConversation(id),
      shouldCallTwilio: (conversation, isSeed) => this._shouldCallTwilio(conversation, isSeed),
      callTwilio: (phone, payload) => this._callTwilio(phone, payload),
      finalizeDelivery: (messageId, patch) => this._finalizeDelivery(messageId, patch),
      acquireDispatchLease: (messageId, workerId) => this._acquireDispatchLease(messageId, workerId),
    });
  }

  async _finalizeDelivery(messageId, { providerMessageId, state, error = null }) {
    const current = await conversationMessageRepository.findById(messageId);
    if (!current) throw appError('NOT_FOUND', 'Mensaje no encontrado', 404);
    const metadata = outboundDeliveryMeta(current.metadataJson, {
      state,
      error: error || undefined,
      dispatching: false,
      dispatchWorkerId: undefined,
      dispatchLeaseUntil: undefined,
      confirmedAt: state === OUTBOUND_DELIVERY_STATES.CONFIRMED ? new Date().toISOString() : undefined,
    });
    await conversationMessageRepository.updateProviderMessageAndMetadata(
      messageId,
      providerMessageId,
      metadata,
    );
    const linked = await conversationMessageRepository.findById(messageId);
    if (linked?.providerMessageId) {
      await twilioMessageDeliveryService.syncDeliveryAfterOutboundLink(linked);
    }
    return linked;
  }

  async _callTwilio(phoneNumber, { body, mediaUrl }) {
    try {
      twilioWhatsAppService.assertConfigured();
      const sent = await twilioWhatsAppService.sendWhatsAppMessage({ to: phoneNumber, body, mediaUrl });
      return sent.sid;
    } catch (error) {
      if (error.code === 'PUBLIC_URL_UNCONFIGURED' || error.code === 'OUTBOUND_MEDIA_URL_SECRET_MISSING') {
        throw appError(
          error.code,
          'No se pudo generar el enlace temporal para Twilio. Verificá APP_BASE_URL y SESSION_SECRET.',
          503,
        );
      }
      if (error.code === 'TWILIO_NOT_CONFIGURED') {
        throw appError(
          'TWILIO_NOT_CONFIGURED',
          'Twilio no está configurado. Verificá TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN y TWILIO_WHATSAPP_FROM.',
          503,
        );
      }
      if (error.code === 'TWILIO_SEND_FAILED') {
        throw appError(
          'TWILIO_SEND_FAILED',
          'No se pudo enviar el mensaje por Twilio. Verificá la configuración o intentá nuevamente.',
          502,
        );
      }
      throw error;
    }
  }

  _shouldCallTwilio(conversation, isSeed) {
    return conversation.channel === 'whatsapp'
      && conversation.provider === 'twilio'
      && !isSeed
      && Boolean(conversation.phoneNumber);
  }

  async _acquireDispatchLease(messageId, workerId) {
    return tryAcquireOutboundDispatchLease(messageId, workerId);
  }

  async _isSeedConversation(conversationId) {
    const messages = await conversationMessageRepository.listByConversationId(
      conversationId,
      { limit: 1, offset: 0, order: 'asc' },
    );
    if (messages[0]?.metadataJson?.seed === true) return true;
    const conv = await conversationRepository.getConversationById(conversationId);
    return conv?.externalUserId?.startsWith('SIM-') ?? false;
  }
}

const agentOutboundSendService = new AgentOutboundSendService();
export default agentOutboundSendService;