import { notifyConversationMessageCreated } from '../../realtime/conversation-live.notify.js';
import { mapConversationPublic } from '../../utils/conversation-inbox.mapper.js';
import {
  discardStoredOutboundAttachment,
  parseAgentOutboundAttachment,
  storePreparedOutboundAttachment,
} from '../outbound-agent-media.service.js';
import { OUTBOUND_DELIVERY_STATES } from './constants.js';
import { appError, hashAgentSendPayload, normalizeClientRequestId } from './helpers.js';

async function persistOrReuseReserved(service, ctx, input) {
  const {
    normalizedRequestId, requestHash, trimmedBody, includeBody, preparedAttachment, batchClientRequestId,
  } = input;
  const preReserved = await service._findReservedOutbound(ctx, normalizedRequestId, requestHash);
  if (preReserved) return { persisted: preReserved, stagedStorage: null };

  let stagedStorage = null;
  if (preparedAttachment) {
    stagedStorage = await storePreparedOutboundAttachment(preparedAttachment);
  }
  try {
    const persisted = await service._persistReservedOutbound(ctx, {
      clientRequestId: normalizedRequestId,
      batchClientRequestId,
      requestHash,
      trimmedBody,
      includeBody,
      preparedAttachment,
      stagedStorage,
      provider: ctx.conversation.provider,
    });
    if (stagedStorage && !persisted.created) {
      await discardStoredOutboundAttachment(stagedStorage.root, stagedStorage.storageKey);
      stagedStorage = null;
    }
    return { persisted, stagedStorage };
  } catch (error) {
    if (stagedStorage) {
      await discardStoredOutboundAttachment(stagedStorage.root, stagedStorage.storageKey);
    }
    throw error;
  }
}

export async function sendSingleItem(service, ctx, input = {}) {
  const {
    body = '',
    attachment = null,
    clientRequestId = null,
    includeBody = true,
    batchClientRequestId = null,
  } = input;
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

  const replay = await service._loadSuccessfulReplay(ctx, normalizedRequestId, requestHash);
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

  await service._guardUncertainOrConflict(ctx, normalizedRequestId, requestHash);
  const reserved = await persistOrReuseReserved(service, ctx, {
    normalizedRequestId, requestHash, trimmedBody, includeBody, preparedAttachment, batchClientRequestId,
  });

  const twilioBody = reserved.persisted.message?.metadataJson?.outboundDelivery?.includeBody
    ? String(reserved.persisted.message.body || '').trim()
    : trimmedBody;

  const deliver = await service._deliverReservedMessage(ctx, reserved.persisted, {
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
