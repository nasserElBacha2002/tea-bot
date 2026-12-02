import { agentsMatch } from '../../utils/agent-identity.js';
import {
  OUTCOMES,
  REASON_CODES,
  TRANSITION_TYPES,
} from '../conversation-attention-transition-log.js';
import { MANUAL_REASSIGN_EVENT } from './constants.js';
import { attentionSnapshot, assertReassignableLocked } from './snapshot.js';

export async function executeReassignTransaction(service, input) {
  const {
    transaction, conversationId, actor, targetAgentId, targetUsername, reason, correlationId,
  } = input;
  const locked = await service.conversationRepo.findByIdForUpdate(conversationId, { transaction });
  assertReassignableLocked(locked);
  if (agentsMatch(locked.assignedAgentId, targetAgentId)) {
    const handoff = await service._latestActiveHandoff(conversationId, transaction);
    return {
      kind: 'idempotent',
      conversation: locked,
      handoff,
      previous: attentionSnapshot(locked),
    };
  }

  const previous = attentionSnapshot(locked);
  const now = new Date();
  const handoff = await service._assignActiveHandoff(
    locked,
    { agentId: targetAgentId, username: targetUsername },
    now,
    transaction,
    { reassign: true },
  );
  const updated = await service.conversationRepo.updateConversation(
    conversationId,
    {
      status: 'assigned',
      assignedAgentId: targetAgentId,
      incrementStatusVersion: true,
    },
    { transaction },
  );
  const stored = updated || { ...locked, status: 'assigned', assignedAgentId: targetAgentId };

  await service.messageRepo.createMessage({
    conversationId,
    direction: 'outbound',
    senderType: 'system',
    body: `${actor.username || 'Un supervisor'} reasignó la conversación a ${targetUsername}. El bot sigue pausado.`,
    provider: locked.provider || 'internal',
    metadataJson: {
      event: MANUAL_REASSIGN_EVENT,
      generatedBy: 'agent_inbox',
      agentId: targetAgentId,
      agentLabel: targetUsername,
      actorLabel: actor.username || null,
    },
  }, { transaction });

  await service.recordAudit({
    actorUserId: actor.agentId,
    entityType: 'conversation',
    entityId: conversationId,
    action: MANUAL_REASSIGN_EVENT,
    beforeJson: previous,
    afterJson: attentionSnapshot(stored),
    metadata: {
      origin: MANUAL_REASSIGN_EVENT,
      reason,
      correlationId,
      outcome: OUTCOMES.confirmed,
      transitionType: TRANSITION_TYPES.manualReassign,
      reasonCode: REASON_CODES.manualReassign,
      actorKind: 'operator',
      actorAgentId: actor.agentId,
      actorUsername: actor.username || null,
      targetUsername,
      targetAgentId,
      previousStatus: previous.status ?? null,
      newStatus: 'assigned',
    },
  }, { transaction });

  return { kind: 'reassigned', conversation: stored, handoff, previous };
}
