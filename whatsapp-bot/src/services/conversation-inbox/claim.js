import conversationRepository from '../../repositories/conversation.repository.js';
import humanHandoffRepository from '../../repositories/human-handoff.repository.js';
import conversationService from '../conversation.service.js';
import conversationTakeoverService, {
  actorFromAdminUser,
  isManualTakeoverEnabled,
} from '../conversation-takeover.service.js';
import { mapConversationPublic } from '../../utils/conversation-inbox.mapper.js';
import { notifyConversationAssigned } from '../../realtime/conversation-live.notify.js';
import { agentsMatch } from '../../utils/agent-identity.js';
import { createHttpAppError } from '../../utils/http-app-error.js';
import {
  OUTCOMES,
  REASON_CODES,
  TRANSITION_TYPES,
  ensureCorrelationId,
  logAttentionTransition,
  outcomeFromError,
} from '../conversation-attention-transition-log.js';

const appError = createHttpAppError;

/**
 * @param {string} conversationId
 * @param {string} agentId
 * @param {object | null} [snapshotBefore]
 * @param {string | null} [correlationId]
 */
export async function assignConversationToAgent(conversationId, agentId, snapshotBefore = null, correlationId = null) {
  const startedAt = Date.now();
  const previousStatus = snapshotBefore?.status ?? null;
  const correlation = ensureCorrelationId(correlationId);
  try {
    const updated = await conversationService.markAssigned(conversationId, agentId);
    let handoff = await humanHandoffRepository.findPendingByConversationId(conversationId);
    if (handoff) {
      await humanHandoffRepository.updateHandoff(handoff.id, {
        status: 'assigned',
        assignedAgentId: agentId,
        assignedAt: new Date(),
      });
    } else {
      handoff = await humanHandoffRepository.findLatestByConversationId(conversationId);
      if (handoff && ['pending', 'assigned'].includes(handoff.status)) {
        await humanHandoffRepository.updateHandoff(handoff.id, {
          status: 'assigned',
          assignedAgentId: agentId,
          assignedAt: new Date(),
        });
      }
    }

    notifyConversationAssigned(updated, handoff);
    const alreadyAssignedToSameAgent = snapshotBefore?.status === 'assigned'
      && agentsMatch(snapshotBefore?.assignedAgentId, agentId)
      && updated?.status === 'assigned';
    const transitionApplied = !alreadyAssignedToSameAgent
      && previousStatus === 'waiting_human'
      && updated?.status === 'assigned';
    logAttentionTransition({
      transitionType: TRANSITION_TYPES.legacyAssign,
      outcome: transitionApplied ? OUTCOMES.confirmed : OUTCOMES.idempotentReplay,
      conversationId,
      handoffId: handoff?.id ?? null,
      correlationId: correlation,
      previousStatus,
      newStatus: updated?.status ?? 'assigned',
      reasonCode: REASON_CODES.waitingHumanClaim,
      actorKind: 'operator',
      actorAgentId: agentId,
      statusVersion: updated?.statusVersion ?? null,
      durationMs: Date.now() - startedAt,
    });
    return updated;
  } catch (error) {
    const { outcome, errorCode } = outcomeFromError(error);
    logAttentionTransition({
      transitionType: TRANSITION_TYPES.legacyAssign,
      outcome,
      conversationId,
      correlationId: correlation,
      previousStatus,
      newStatus: previousStatus,
      reasonCode: REASON_CODES.waitingHumanClaim,
      actorKind: 'operator',
      actorAgentId: agentId,
      errorCode,
      durationMs: Date.now() - startedAt,
    });
    throw error;
  }
}

/**
 * @param {string} conversationId
 * @param {string} agentId
 * @param {object | null} [actor]
 */
export async function claimInboxConversation(conversationId, agentId, actor = null) {
  if (isManualTakeoverEnabled()) {
    const viewer = actorFromAdminUser(actor);
    if (!viewer) {
      throw appError('FORBIDDEN', 'No tenés permiso para tomar conversaciones.', 403);
    }
    return conversationTakeoverService.takeover({
      conversationId,
      actor: viewer,
    });
  }
  const conversation = await conversationRepository.getConversationById(conversationId);
  if (!conversation) {
    throw appError('NOT_FOUND', 'Conversación no encontrada', 404);
  }
  if (conversation.status === 'closed') {
    throw appError(
      'CONVERSATION_CLOSED',
      'No se puede tomar una conversación cerrada',
      409,
    );
  }
  if (conversation.status === 'bot') {
    throw appError(
      'CONVERSATION_BOT_ACTIVE',
      'El bot está activo en esta conversación. No se puede tomar sin derivación humana.',
      409,
    );
  }
  if (conversation.status === 'assigned' || conversation.status === 'paused') {
    return { conversation: mapConversationPublic(conversation) };
  }
  if (conversation.status !== 'waiting_human') {
    throw appError(
      'INVALID_STATE',
      'Solo se pueden tomar conversaciones en espera de humano',
      409,
    );
  }

  const correlationId = ensureCorrelationId();
  const updated = await assignConversationToAgent(conversationId, agentId, conversation, correlationId);
  return { conversation: mapConversationPublic(updated) };
}