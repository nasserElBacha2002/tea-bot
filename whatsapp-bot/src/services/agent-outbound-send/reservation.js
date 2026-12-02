import conversationMessageRepository from '../../repositories/conversation-message.repository.js';
import attachmentRepository from '../../repositories/conversation-message-attachment.repository.js';
import { withTransaction } from '../../db/index.js';
import { agentsMatch } from '../../utils/agent-identity.js';
import { OUTBOUND_DELIVERY_STATES } from './constants.js';
import {
  appError,
  findAgentSendOperation,
  insertAgentSendOperation,
  isUniqueViolation,
  loadMessageForClientRequest,
  mapPublicResult,
} from './helpers.js';

export async function guardUncertainOrConflict(ctx, clientRequestId, requestHash) {
  const existing = await findAgentSendOperation(ctx.conversation.id, clientRequestId);
  if (!existing) return;
  if (!agentsMatch(existing.actorAgentId, ctx.actorAgentId)) {
    throw appError('FORBIDDEN', 'No tenés permiso para reutilizar esta solicitud.', 403);
  }
  if (existing.requestHash !== requestHash) {
    throw appError(
      'IDEMPOTENCY_CONFLICT',
      'Ese identificador de solicitud ya fue usado con otros datos.',
      409,
    );
  }
  const message = await loadMessageForClientRequest(ctx.conversation.id, clientRequestId);
  if (!message) return;
  const state = message.metadataJson?.outboundDelivery?.state;
  if (state === OUTBOUND_DELIVERY_STATES.UNCERTAIN) {
    throw appError(
      'OUTBOUND_UNCERTAIN',
      'El envío quedó en estado incierto. No se reintenta automáticamente.',
      409,
      { messageId: message.id },
    );
  }
}

export async function loadSuccessfulReplay(ctx, clientRequestId, requestHash) {
  const existing = await findAgentSendOperation(ctx.conversation.id, clientRequestId);
  if (!existing) return null;
  if (!agentsMatch(existing.actorAgentId, ctx.actorAgentId)) {
    throw appError('FORBIDDEN', 'No tenés permiso para reutilizar esta solicitud.', 403);
  }
  if (existing.requestHash !== requestHash) {
    throw appError(
      'IDEMPOTENCY_CONFLICT',
      'Ese identificador de solicitud ya fue usado con otros datos.',
      409,
    );
  }
  const message = await loadMessageForClientRequest(ctx.conversation.id, clientRequestId);
  if (!message) return null;
  const state = message.metadataJson?.outboundDelivery?.state;
  if (state === OUTBOUND_DELIVERY_STATES.CONFIRMED || message.providerMessageId) {
    const attachments = await attachmentRepository.findByMessageId(message.id);
    return mapPublicResult(ctx.conversation, message, attachments);
  }
  return null;
}

export async function findReservedOutbound(ctx, clientRequestId, requestHash) {
  const existing = await findAgentSendOperation(ctx.conversation.id, clientRequestId);
  if (!existing) return null;
  if (!agentsMatch(existing.actorAgentId, ctx.actorAgentId)) {
    throw appError('FORBIDDEN', 'No tenés permiso para reutilizar esta solicitud.', 403);
  }
  if (existing.requestHash !== requestHash) {
    throw appError(
      'IDEMPOTENCY_CONFLICT',
      'Ese identificador de solicitud ya fue usado con otros datos.',
      409,
    );
  }
  const message = await loadMessageForClientRequest(ctx.conversation.id, clientRequestId);
  if (!message) return null;
  const state = message.metadataJson?.outboundDelivery?.state;
  if (state === OUTBOUND_DELIVERY_STATES.CONFIRMED || message.providerMessageId) {
    return null;
  }
  if (state === OUTBOUND_DELIVERY_STATES.UNCERTAIN) {
    throw appError(
      'OUTBOUND_UNCERTAIN',
      'El envío quedó en estado incierto. No se reintenta automáticamente.',
      409,
      { messageId: message.id },
    );
  }
  const attachments = await attachmentRepository.findByMessageId(message.id);
  return {
    message,
    attachmentRow: attachments[0] || null,
    conversation: ctx.conversation,
    created: false,
  };
}

async function replayReservedMessage(ctx, clientRequestId, transaction, missingCode) {
  const message = await loadMessageForClientRequest(
    ctx.conversation.id,
    clientRequestId,
    { transaction },
  );
  if (!message) {
    throw appError(
      missingCode,
      missingCode === 'OUTBOUND_INCONSISTENT'
        ? 'Reserva sin mensaje persistido'
        : 'Otro envío con el mismo identificador está en curso.',
      missingCode === 'OUTBOUND_INCONSISTENT' ? 500 : 409,
    );
  }
  const attachments = await attachmentRepository.findByMessageId(message.id, { transaction });
  return {
    replayMessage: {
      message,
      attachmentRow: attachments[0] || null,
      conversation: ctx.conversation,
      created: false,
    },
  };
}

function assertReusableOperation(existing, ctx, requestHash) {
  if (!agentsMatch(existing.actorAgentId, ctx.actorAgentId)) {
    throw appError('FORBIDDEN', 'No tenés permiso para reutilizar esta solicitud.', 403);
  }
  if (existing.requestHash !== requestHash) {
    throw appError(
      'IDEMPOTENCY_CONFLICT',
      'Ese identificador de solicitud ya fue usado con otros datos.',
      409,
    );
  }
}

async function replayAfterUniqueViolation(ctx, input, transaction) {
  const raced = await findAgentSendOperation(
    ctx.conversation.id,
    input.clientRequestId,
    { transaction },
  );
  if (!raced) {
    throw appError(
      'OUTBOUND_IN_PROGRESS',
      'Otro envío con el mismo identificador está en curso.',
      409,
    );
  }
  assertReusableOperation(raced, ctx, input.requestHash);
  return replayReservedMessage(ctx, input.clientRequestId, transaction, 'OUTBOUND_IN_PROGRESS');
}

/**
 * @param {object} ctx
 * @param {object} input
 * @param {import('../../types/persistence-options.js').TransactionOptions} [options]
 */
export async function reserveOperation(ctx, input, options = {}) {
  const { transaction } = options;
  const existing = await findAgentSendOperation(
    ctx.conversation.id,
    input.clientRequestId,
    { transaction },
  );
  if (existing) {
    assertReusableOperation(existing, ctx, input.requestHash);
    return replayReservedMessage(ctx, input.clientRequestId, transaction, 'OUTBOUND_INCONSISTENT');
  }

  try {
    await insertAgentSendOperation({
      conversationId: ctx.conversation.id,
      clientRequestId: input.clientRequestId,
      actorAgentId: ctx.actorAgentId,
      requestHash: input.requestHash,
    }, { transaction });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    return replayAfterUniqueViolation(ctx, input, transaction);
  }

  return { replayMessage: null };
}

export async function persistReservedOutbound(ctx, input) {
  return withTransaction(async (transaction) => {
    const reserved = await reserveOperation(ctx, input, { transaction });
    if (reserved.replayMessage) return reserved.replayMessage;

    const message = await conversationMessageRepository.createMessage({
      conversationId: ctx.conversation.id,
      direction: 'outbound',
      senderType: 'agent',
      body: input.trimmedBody,
      provider: input.provider,
      providerMessageId: null,
      metadataJson: {
        generatedBy: 'agent_inbox',
        agentId: ctx.actorAgentId,
        clientRequestId: input.clientRequestId,
        batchClientRequestId: input.batchClientRequestId || undefined,
        hasAttachment: Boolean(input.preparedAttachment),
        outboundDelivery: {
          state: OUTBOUND_DELIVERY_STATES.PENDING,
          requestHash: input.requestHash,
          includeBody: Boolean(input.includeBody && input.trimmedBody),
        },
      },
    }, { transaction });

    let attachmentRow = null;
    if (input.preparedAttachment && input.stagedStorage) {
      attachmentRow = await attachmentRepository.insertStored({
        messageId: message.id,
        conversationId: ctx.conversation.id,
        mimeType: input.preparedAttachment.mimeType,
        byteSize: input.preparedAttachment.byteSize,
        originalName: input.preparedAttachment.originalName,
        storageKey: input.stagedStorage.storageKey,
        sha256: input.preparedAttachment.sha256,
      }, { transaction });
    }

    const conversation = await ctx.touchConversationInTransaction(
      ctx.conversation.id,
      ctx,
      { transaction },
    );

    return {
      message,
      attachmentRow,
      conversation,
      created: true,
    };
  });
}