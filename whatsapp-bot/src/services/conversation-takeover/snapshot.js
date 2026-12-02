import { createHttpAppError } from '../../utils/http-app-error.js';

const appError = createHttpAppError;

export function reentryStatusOf(conversation) {
  const status = conversation?.reentryJson?.status;
  return status == null || status === '' ? null : String(status);
}

export function attentionSnapshot(conversation) {
  return {
    status: conversation?.status ?? null,
    assignedAgentId: conversation?.assignedAgentId ?? null,
    statusVersion: conversation?.statusVersion ?? null,
    currentNodeKey: conversation?.currentNodeKey ?? null,
    reentryStatus: reentryStatusOf(conversation),
  };
}

export function clearPendingReentry(conversation) {
  const status = reentryStatusOf(conversation);
  return status === 'pending' || status === 'awaiting_choice';
}

export function assertExpectedStatusVersion(locked, expectedVersion) {
  if (expectedVersion == null || expectedVersion === '') return;
  const expected = Number(expectedVersion);
  const current = locked.statusVersion;
  if (current == null || !Number.isInteger(expected) || expected !== current) {
    throw appError(
      'STATUS_VERSION_CONFLICT',
      'La conversación cambió. Actualizá el inbox e intentá de nuevo.',
      409,
      { statusVersion: current ?? null },
    );
  }
}

export function assertReassignableLocked(locked) {
  if (!locked) throw appError('NOT_FOUND', 'Conversación no encontrada', 404);
  if (locked.status === 'closed') {
    throw appError('CONVERSATION_CLOSED', 'No se puede reasignar una conversación cerrada', 409);
  }
  if (locked.status !== 'assigned' && locked.status !== 'paused') {
    throw appError(
      'CONVERSATION_NOT_ASSIGNED',
      'Solo se reasigna una conversación que ya tiene un agente. Para tomarla usá la toma manual.',
      409,
    );
  }
  if (!locked.assignedAgentId) {
    throw appError(
      'CONVERSATION_NOT_ASSIGNED',
      'La conversación no tiene un agente asignado.',
      409,
    );
  }
}

export function attentionCommitFields(txResult, committed, actor, confirmed) {
  const previousStatus = confirmed
    ? (txResult.previous?.status ?? null)
    : (txResult.previous?.status ?? committed?.status ?? null);
  const newStatus = confirmed
    ? (committed?.status ?? 'assigned')
    : (committed?.status ?? null);
  return {
    handoffId: txResult.handoff?.id ?? null,
    previousStatus,
    newStatus,
    actorAgentId: actor?.agentId || null,
    statusVersion: committed?.statusVersion ?? null,
  };
}
