const TRANSITION_LABELS: Record<string, string> = {
  bot_handoff: 'Derivación a humano',
  manual_takeover: 'Toma manual',
  manual_reassign: 'Reasignación',
  legacy_assign: 'Asignación (legado)',
  return_to_bot: 'Devolución al bot',
  reopen: 'Reapertura',
  reentry: 'Reentrada del usuario',
  legacy_state_normalized: 'Normalización de estado',
};

const OUTCOME_LABELS: Record<string, string> = {
  confirmed: 'Confirmado',
  rejected: 'Rechazado',
  aborted: 'Abortado',
  idempotent_replay: 'Reintento idempotente',
  error: 'Error',
};

const REASON_LABELS: Record<string, string> = {
  human_handoff: 'Derivación',
  fallback_handoff: 'Derivación (fallback)',
  manual_takeover: 'Toma manual',
  manual_reassign: 'Reasignación',
  waiting_human_claim: 'Reclamo en espera',
  return_to_bot: 'Devolución al bot',
  inbox_close: 'Cierre en inbox',
  inbox_return: 'Devolver al bot',
  reentry_inbound: 'Mensaje de reentrada',
  reentry_replayed: 'Reentrada repetida',
};

export function attentionTransitionTypeLabel(type: string): string {
  return TRANSITION_LABELS[type] ?? type;
}

export function attentionTransitionOutcomeLabel(outcome: string | null | undefined): string {
  if (!outcome) return '—';
  return OUTCOME_LABELS[outcome] ?? outcome;
}

export function attentionTransitionReasonLabel(reason: string | null | undefined): string {
  if (!reason) return '';
  return REASON_LABELS[reason] ?? reason;
}