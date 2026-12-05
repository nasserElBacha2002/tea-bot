import auditLogRepository from '../repositories/audit-log.repository.js';
import auditLogService from './audit-log.service.js';
import { OUTCOMES, TRANSITION_TYPES } from './conversation-attention-transition-codes.js';

/** Ya auditados en transacción por conversation-takeover.service (insertAuditLog). */
/** @type {Set<string>} */
const PERSIST_SKIPPED_TRANSITIONS = new Set([
  TRANSITION_TYPES.manualTakeover,
  TRANSITION_TYPES.manualReassign,
]);

/**
 * @param {Record<string, unknown>} body Payload ya sanitizado (post-sanitizePayload).
 */
export function shouldPersistAttentionTransition(body) {
  const conversationId = body.conversationId ? String(body.conversationId) : null;
  const transitionType = body.transitionType ? String(body.transitionType) : null;
  const outcome = body.outcome ? String(body.outcome) : null;
  if (!conversationId || !transitionType || !outcome) return false;
  if (PERSIST_SKIPPED_TRANSITIONS.has(transitionType)) return false;
  return true;
}

/**
 * Persiste transiciones de atención en audit_logs (DIN-446). Fallos no afectan la operación.
 * @param {Record<string, unknown>} body Payload ya sanitizado (post-sanitizePayload).
 */
export async function persistAttentionTransitionAudit(body) {
  try {
    if (!shouldPersistAttentionTransition(body)) return;

    const conversationId = String(body.conversationId);
    const transitionType = String(body.transitionType);
    const outcome = String(body.outcome);
    const correlationId = body.correlationId ? String(body.correlationId) : null;
    const actorAgentId = body.actorAgentId ? String(body.actorAgentId) : null;

    if (
      correlationId
      && await auditLogRepository.findAttentionAuditByCorrelation(
        conversationId,
        transitionType,
        correlationId,
      )
    ) {
      return;
    }

    await auditLogService.record({
      actorUserId: actorAgentId,
      entityType: 'conversation',
      entityId: conversationId,
      action: transitionType,
      beforeJson: {
        status: body.previousStatus ?? null,
      },
      afterJson: {
        status: body.newStatus ?? null,
        outcome,
        reasonCode: body.reasonCode ?? null,
        reentryArmed: body.reentryArmed ?? null,
      },
      metadata: {
        correlationId: correlationId || null,
        transitionType,
        outcome,
        reasonCode: body.reasonCode ?? null,
        actorKind: body.actorKind ?? null,
        actorAgentId: actorAgentId || null,
        resolvedHandoffCount: body.resolvedHandoffCount ?? null,
        endedSessionCount: body.endedSessionCount ?? null,
        reentryArmed: body.reentryArmed ?? null,
        previousStatus: body.previousStatus ?? null,
        newStatus: body.newStatus ?? null,
      },
    });
  } catch (error) {
    // The transition audit is best-effort and does not roll back the attention change.
    console.warn(
      `[attention-transition-audit] persist_failed reason=${error instanceof Error ? error.message : String(error)}`,
    );
  }
}