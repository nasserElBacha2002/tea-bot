import { agentsMatch } from '../../utils/agent-identity.js';
import { createHttpAppError } from '../../utils/http-app-error.js';
import {
  OUTCOMES,
  REASON_CODES,
  TRANSITION_TYPES,
} from '../conversation-attention-transition-log.js';
import { MANUAL_TAKEOVER_EVENT } from './constants.js';
import {
  attentionSnapshot,
  assertExpectedStatusVersion,
  clearPendingReentry,
} from './snapshot.js';

const appError = createHttpAppError;

async function persistTakeoverAssignment(service, input) {
  const { locked, actor, conversationId, clientRequestId, correlationId, reason, transaction } = input;
  const previous = attentionSnapshot(locked);
  const now = new Date();
  const handoff = await service._assignActiveHandoff(locked, actor, now, transaction);
  await service.sessionRepo.pauseAllOpenForConversation(conversationId, { transaction });

  const patch = {
    status: 'assigned',
    assignedAgentId: actor.agentId,
    incrementStatusVersion: true,
  };
  if (clearPendingReentry(locked)) patch.reentryJson = null;

  const updated = await service.conversationRepo.updateConversation(
    conversationId,
    patch,
    { transaction },
  );
  const stored = updated || { ...locked, ...patch, reentryJson: patch.reentryJson ?? locked.reentryJson };

  await service.messageRepo.createMessage({
    conversationId,
    direction: 'outbound',
    senderType: 'system',
    body: `${actor.username || 'Un agente'} tomó la conversación. El bot quedó pausado.`,
    provider: locked.provider || 'internal',
    metadataJson: {
      event: MANUAL_TAKEOVER_EVENT,
      generatedBy: 'agent_inbox',
      agentId: actor.agentId,
      agentLabel: actor.username || null,
      clientRequestId,
    },
  }, { transaction });

  await service.recordAudit({
    actorUserId: actor.agentId,
    entityType: 'conversation',
    entityId: conversationId,
    action: MANUAL_TAKEOVER_EVENT,
    beforeJson: previous,
    afterJson: attentionSnapshot(stored),
    metadata: {
      origin: MANUAL_TAKEOVER_EVENT,
      reason: reason || null,
      clientRequestId,
      correlationId,
      outcome: OUTCOMES.confirmed,
      transitionType: TRANSITION_TYPES.manualTakeover,
      reasonCode: REASON_CODES.manualTakeover,
      actorKind: 'operator',
      actorAgentId: actor.agentId,
      actorUsername: actor.username || null,
      previousNodeKey: previous.currentNodeKey,
      previousStatus: previous.status ?? null,
      newStatus: 'assigned',
    },
  }, { transaction });

  return { stored, handoff, previous };
}

export async function executeTakeoverTransaction(service, input) {
  const {
    transaction, conversationId, actor, clientRequestId, requestHash, expectedVersion, reason, correlationId,
  } = input;
  const locked = await service.conversationRepo.findByIdForUpdate(conversationId, { transaction });
  if (!locked) throw appError('NOT_FOUND', 'Conversación no encontrada', 404);

  if (clientRequestId) {
    const replay = await service._replayRequest({
      transaction,
      conversationId,
      operation: 'takeover',
      clientRequestId,
      actor,
      requestHash,
      locked,
      stillOwns: (row) => Boolean(row.assignedAgentId)
        && (row.status === 'assigned' || row.status === 'paused')
        && agentsMatch(row.assignedAgentId, actor.agentId),
    });
    if (replay) return replay;
  }

  if (locked.status === 'closed') {
    throw appError('CONVERSATION_CLOSED', 'No se puede tomar una conversación cerrada', 409);
  }
  assertExpectedStatusVersion(locked, expectedVersion);

  const owned = Boolean(locked.assignedAgentId)
    && (locked.status === 'assigned' || locked.status === 'paused');
  if (owned && agentsMatch(locked.assignedAgentId, actor.agentId)) {
    if (clientRequestId) {
      await service._saveRequest({
        conversationId,
        operation: 'takeover',
        clientRequestId,
        actorAgentId: actor.agentId,
        requestHash,
      }, transaction);
    }
    const handoff = await service._latestActiveHandoff(conversationId, transaction);
    return {
      kind: 'idempotent',
      conversation: locked,
      handoff,
      previous: attentionSnapshot(locked),
    };
  }
  if (owned) {
    throw appError(
      'CONVERSATION_OWNED',
      'La conversación ya está asignada a otro agente.',
      409,
      { assignedAgentId: locked.assignedAgentId },
    );
  }
  if (!['bot', 'waiting_human', 'paused', 'assigned'].includes(locked.status)) {
    throw appError('INVALID_STATE', 'Estado de conversación no compatible con la toma', 409);
  }

  const assigned = await persistTakeoverAssignment(service, {
    locked, actor, conversationId, clientRequestId, correlationId, reason, transaction,
  });
  if (clientRequestId) {
    await service._saveRequest({
      conversationId,
      operation: 'takeover',
      clientRequestId,
      actorAgentId: actor.agentId,
      requestHash,
    }, transaction);
  }
  return { kind: 'taken', conversation: assigned.stored, handoff: assigned.handoff, previous: assigned.previous };
}
