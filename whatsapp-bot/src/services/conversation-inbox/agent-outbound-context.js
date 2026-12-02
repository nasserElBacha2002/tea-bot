import conversationRepository from '../../repositories/conversation.repository.js';
import { withTransaction } from '../../db/index.js';
import conversationTakeoverService, {
  actorFromAdminUser,
  isManualTakeoverEnabled,
} from '../conversation-takeover.service.js';
import { createHttpAppError } from '../../utils/http-app-error.js';
import { HUMAN_REPLY_STATUSES, humanAttentionReplyAllowed } from './filters.js';

const appError = createHttpAppError;

/**
 * @param {string} conversationId
 * @param {object | null} actor
 */
export async function buildOwnedAgentOutboundContext(conversationId, actor) {
  const viewer = actorFromAdminUser(actor);
  if (!viewer) {
    throw appError('FORBIDDEN', 'No tenés permiso para responder esta conversación.', 403);
  }

  let conversation = await conversationRepository.getConversationById(conversationId);
  if (!conversation) throw appError('NOT_FOUND', 'Conversación no encontrada', 404);
  if (conversation.status === 'closed') {
    throw appError('CONVERSATION_CLOSED', 'No se puede responder una conversación cerrada', 409);
  }
  if (conversation.status === 'bot') {
    throw appError(
      'CONVERSATION_BOT_ACTIVE',
      'Para responder, primero tomá la conversación o derivá al equipo humano',
      409,
    );
  }
  if (conversation.status === 'waiting_human') {
    await conversationTakeoverService.takeover({ conversationId, actor: viewer });
    conversation = await conversationRepository.getConversationById(conversationId);
  }

  const authorized = await withTransaction(async (transaction) => {
    const locked = await conversationRepository.findByIdForUpdate(conversationId, { transaction });
    if (!locked) throw appError('NOT_FOUND', 'Conversación no encontrada', 404);
    if (!humanAttentionReplyAllowed(locked, viewer)) {
      throw appError(
        'CONVERSATION_OWNED',
        'La conversación ya está asignada a otro agente.',
        409,
        { assignedAgentId: locked.assignedAgentId },
      );
    }
    return locked;
  });

  return {
    conversation: authorized,
    actorAgentId: viewer.agentId,
    viewer,
    touchConversationInTransaction: async (id, ctx, options = {}) => {
      const { transaction } = options;
      const locked = await conversationRepository.findByIdForUpdate(id, { transaction });
      const stillReplyable = Boolean(locked) && humanAttentionReplyAllowed(locked, ctx.viewer);
      return conversationRepository.updateConversation(
        id,
        stillReplyable
          ? { status: 'assigned', assignedAgentId: locked.assignedAgentId, lastMessageAt: new Date() }
          : { lastMessageAt: new Date() },
        { transaction },
      ) || locked;
    },
    touchConversationAfterSend: async (id, ctx) => {
      const current = await conversationRepository.getConversationById(id);
      const stillReplyable = Boolean(current) && humanAttentionReplyAllowed(current, ctx.viewer);
      return conversationRepository.updateConversation(
        id,
        stillReplyable
          ? { status: 'assigned', assignedAgentId: current.assignedAgentId, lastMessageAt: new Date() }
          : { lastMessageAt: new Date() },
      ) || current;
    },
  };
}

/**
 * @param {{ claimConversation: (conversationId: string, agentId: string, actor: null) => Promise<any> }} inbox
 * @param {string} conversationId
 * @param {string} agentId
 */
export async function buildSharedAgentOutboundContext(inbox, conversationId, agentId) {
  let conversation = await conversationRepository.getConversationById(conversationId);
  if (!conversation) {
    throw appError('NOT_FOUND', 'Conversación no encontrada', 404);
  }
  if (conversation.status === 'closed') {
    throw appError(
      'CONVERSATION_CLOSED',
      'No se puede responder una conversación cerrada',
      409,
    );
  }
  if (conversation.status === 'bot') {
    throw appError(
      'CONVERSATION_BOT_ACTIVE',
      'Para responder, primero tomá la conversación o derivá al equipo humano',
      409,
    );
  }

  if (conversation.status === 'waiting_human') {
    const claimed = await inbox.claimConversation(conversationId, agentId, null);
    conversation = await conversationRepository.getConversationById(claimed.conversation.id);
  }

  if (!HUMAN_REPLY_STATUSES.has(conversation.status)) {
    throw appError('INVALID_STATE', 'Estado de conversación no compatible con respuesta manual', 409);
  }

  const patchAssigned = {
    status: 'assigned',
    assignedAgentId: agentId,
    lastMessageAt: new Date(),
  };

  return {
    conversation,
    actorAgentId: agentId,
    touchConversationInTransaction: async (id, _ctx, options = {}) => {
      const { transaction } = options;
      return conversationRepository.updateConversation(id, patchAssigned, { transaction }) || conversation;
    },
    touchConversationAfterSend: async (id) =>
      conversationRepository.updateConversation(id, patchAssigned) || conversation,
  };
}

/**
 * @param {{ claimConversation: Function }} inbox
 * @param {string} conversationId
 * @param {string} agentId
 * @param {object | null} actor
 */
export async function buildAgentOutboundContext(inbox, conversationId, agentId, actor) {
  if (isManualTakeoverEnabled()) {
    return buildOwnedAgentOutboundContext(conversationId, actor);
  }
  return buildSharedAgentOutboundContext(inbox, conversationId, agentId);
}