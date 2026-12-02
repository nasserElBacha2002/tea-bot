/** Códigos técnicos de export / cierre de episodio (conversation_sheet_exports.final_status). */
export const CLOSURE_REASON_CODES = Object.freeze({
  completed: 'completed',
  infoProvided: 'info_provided',
  humanHandoff: 'human_handoff',
  fallbackHandoff: 'fallback_handoff',
  cancelledByUser: 'cancelled_by_user',
  error: 'error',
  abandoned: 'abandoned',
  inactivityTimeout: 'inactivity_timeout',
});

/** Resultado agregado para reportes (distinto de conversations.status operativo). */
export const CLOSURE_OUTCOMES = Object.freeze({
  resolved: 'resolved',
  unresolved: 'unresolved',
  escalated: 'escalated',
  error: 'error',
  unknown: 'unknown',
});

/** Exportaciones contabilizables en métricas de episodio (excluye failed/ambiguous). */
export const SUCCESSFUL_EXPORT_STATUSES = Object.freeze([
  'appended',
  'updated',
  'reconciled',
  'confirmed',
]);

/** @type {Set<string>} */
const RESOLVED_STATUSES = new Set([
  CLOSURE_REASON_CODES.completed,
  CLOSURE_REASON_CODES.infoProvided,
]);

/** @type {Set<string>} */
const ESCALATED_STATUSES = new Set([
  CLOSURE_REASON_CODES.humanHandoff,
  CLOSURE_REASON_CODES.fallbackHandoff,
]);

/** @type {Set<string>} */
const UNRESOLVED_STATUSES = new Set([
  CLOSURE_REASON_CODES.abandoned,
  CLOSURE_REASON_CODES.inactivityTimeout,
  CLOSURE_REASON_CODES.cancelledByUser,
]);

function sqlInList(statuses) {
  return [...statuses].map((s) => `N'${s}'`).join(', ');
}

/**
 * Expresión SQL CASE alineada con classifyClosureFromFinalStatus (una sola fuente de reglas).
 * @param {string} columnRef
 */
export function buildSqlClosureOutcomeCase(columnRef = 'final_status') {
  return `CASE
    WHEN ${columnRef} IN (${sqlInList(RESOLVED_STATUSES)}) THEN N'${CLOSURE_OUTCOMES.resolved}'
    WHEN ${columnRef} IN (${sqlInList(ESCALATED_STATUSES)}) THEN N'${CLOSURE_OUTCOMES.escalated}'
    WHEN ${columnRef} = N'${CLOSURE_REASON_CODES.error}' THEN N'${CLOSURE_OUTCOMES.error}'
    WHEN ${columnRef} IN (${sqlInList(UNRESOLVED_STATUSES)}) THEN N'${CLOSURE_OUTCOMES.unresolved}'
  WHEN ${columnRef} IS NULL OR LTRIM(RTRIM(${columnRef})) = N'' THEN N'${CLOSURE_OUTCOMES.unknown}'
    ELSE N'${CLOSURE_OUTCOMES.unknown}'
  END`;
}

export function buildSqlSuccessfulExportStatusInList() {
  return SUCCESSFUL_EXPORT_STATUSES.map((s) => `N'${s}'`).join(', ');
}

/**
 * @param {string | null | undefined} finalStatus
 * @param {string | null | undefined} [contextReason]
 * @returns {{ closureOutcome: string | null, closureReasonCode: string | null }}
 */
export function classifyClosureFromFinalStatus(finalStatus, contextReason = null) {
  const reason = String(contextReason || '').trim().toLowerCase();
  const status = String(finalStatus || '').trim().toLowerCase();

  if (!status) {
    return { closureOutcome: null, closureReasonCode: null };
  }
  if (RESOLVED_STATUSES.has(status)) {
    return { closureOutcome: CLOSURE_OUTCOMES.resolved, closureReasonCode: status };
  }
  if (ESCALATED_STATUSES.has(status)) {
    return { closureOutcome: CLOSURE_OUTCOMES.escalated, closureReasonCode: status };
  }
  if (status === CLOSURE_REASON_CODES.error) {
    return { closureOutcome: CLOSURE_OUTCOMES.error, closureReasonCode: status };
  }
  if (UNRESOLVED_STATUSES.has(status) || reason === CLOSURE_REASON_CODES.inactivityTimeout) {
    const code = UNRESOLVED_STATUSES.has(status)
      ? status
      : (status || CLOSURE_REASON_CODES.inactivityTimeout);
    return { closureOutcome: CLOSURE_OUTCOMES.unresolved, closureReasonCode: code };
  }
  return { closureOutcome: CLOSURE_OUTCOMES.unknown, closureReasonCode: status };
}

export function isUnresolvedClosureOutcome(outcome) {
  return String(outcome || '').toLowerCase() === CLOSURE_OUTCOMES.unresolved;
}

export function isCountableEpisodeOutcome(outcome) {
  const key = String(outcome || '').toLowerCase();
  return Boolean(key) && key !== CLOSURE_OUTCOMES.unknown;
}