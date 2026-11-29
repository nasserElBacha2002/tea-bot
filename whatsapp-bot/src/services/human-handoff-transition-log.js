import {
  OUTCOMES,
  TRANSITION_TYPES,
} from './conversation-attention-transition-log.js';

/**
 * Registra la transición ya confirmada. Las decisiones quedan fuera del servicio
 * para no sumar complejidad ciclomática al archivo principal.
 * @param {(payload: object) => void} logTransition
 * @param {object | null | undefined} telemetry
 */
export function emitCommittedHandoffTransition(logTransition, telemetry) {
  if (!telemetry) return;
  const { correlationId, startedAt, reasonCode, txResult } = telemetry;
  const durationMs = Date.now() - (startedAt || Date.now());
  if (txResult?.aborted) {
    logTransition({
      transitionType: TRANSITION_TYPES.botHandoff,
      outcome: OUTCOMES.aborted,
      conversationId: telemetry.conversationId,
      correlationId,
      previousStatus: txResult.lockedPreviousStatus,
      newStatus: txResult.conversation?.status ?? txResult.lockedPreviousStatus,
      reasonCode,
      actorKind: 'bot',
      durationMs,
    });
    return;
  }
  logTransition({
    transitionType: TRANSITION_TYPES.botHandoff,
    outcome: txResult.transitionApplied ? OUTCOMES.confirmed : OUTCOMES.idempotentReplay,
    conversationId: txResult.conversation?.id || telemetry.conversationId,
    handoffId: txResult.handoff?.id ?? null,
    correlationId,
    previousStatus: txResult.lockedPreviousStatus,
    newStatus: txResult.conversation?.status ?? 'waiting_human',
    reasonCode,
    actorKind: 'bot',
    handoffCreated: Boolean(txResult.created),
    statusVersion: txResult.conversation?.statusVersion ?? null,
    durationMs,
  });
}
