/** Códigos cerrados de los logs de atención (DIN-434). Sin decisiones. */

export const OUTCOMES = Object.freeze({
  confirmed: 'confirmed',
  rejected: 'rejected',
  aborted: 'aborted',
  idempotentReplay: 'idempotent_replay',
  error: 'error',
});

export const TRANSITION_TYPES = Object.freeze({
  botHandoff: 'bot_handoff',
  manualTakeover: 'manual_takeover',
  manualReassign: 'manual_reassign',
  legacyAssign: 'legacy_assign',
  returnToBot: 'return_to_bot',
  reopen: 'reopen',
  reentry: 'reentry',
  legacyNormalize: 'legacy_state_normalized',
});

export const REASON_CODES = Object.freeze({
  humanHandoff: 'human_handoff',
  fallbackHandoff: 'fallback_handoff',
  manualTakeover: 'manual_takeover',
  manualReassign: 'manual_reassign',
  waitingHumanClaim: 'waiting_human_claim',
  newInboundMessage: 'new_inbound_message',
  returnToBot: 'return_to_bot',
  inboxClose: 'inbox_close',
  inboxReturn: 'inbox_return',
  legacyNormalize: 'legacy_state_normalized',
  reentryInbound: 'reentry_inbound',
  reentryReplayed: 'reentry_replayed',
  reentryLegacyReturn: 'reentry_legacy_return',
  reentryInactivity: 'reentry_inactivity',
  reentryPolicyLegacy: 'reentry_policy_legacy',
  reentryHandoff: 'reentry_handoff',
});

export const ERROR_CODES = Object.freeze({
  unexpectedFailure: 'UNEXPECTED_FAILURE',
  runtimeResetFailed: 'RUNTIME_RESET_FAILED',
  historicalFlowUnavailable: 'HISTORICAL_FLOW_UNAVAILABLE',
  resumeFlowUnavailable: 'RESUME_FLOW_UNAVAILABLE',
});

export const TECHNICAL_ERROR_CODES = new Set([
  ...Object.values(ERROR_CODES),
  'ETIMEOUT',
  'ECONNRESET',
  'CONVERSATION_PERSISTENCE_UNAVAILABLE',
]);

export const OPERATIONAL_ERROR_CODES = new Set([
  'FORBIDDEN',
  'NOT_FOUND',
  'CONVERSATION_CLOSED',
  'CONVERSATION_OWNED',
  'INVALID_STATE',
  'STATUS_VERSION_CONFLICT',
  'TAKEOVER_DISABLED',
  'REASON_REQUIRED',
  'TARGET_REQUIRED',
  'TARGET_AGENT_NOT_FOUND',
  'CONVERSATION_NOT_ASSIGNED',
  'HANDOFF_NOT_ACTIVE',
  'IDEMPOTENCY_CONFLICT',
  'IDEMPOTENCY_STALE',
  'CONVERSATION_BOT_ACTIVE',
  'ATTACHMENT_NOT_AVAILABLE',
  'VALIDATION',
]);

export const CONVERSATION_STATUSES = new Set(['bot', 'waiting_human', 'assigned', 'paused', 'closed']);

export const REENTRY_ACTION_CODES = new Set([
  'handoff', 'prompt', 'present_node', 'present_entry', 'fresh', 'continue',
  'legacy_cleared', 'reprompt', 'human_skip', 'delegate',
  'reentry_inbound', 'reentry_legacy_rollback', 'reentry_historical_flow_unavailable',
  'reentry_runtime_reset_failed', 'reentry_resume_flow_unavailable',
]);

export const AUXILIARY_LEGACY_EVENTS = new Set([
  'manual_takeover_runtime_reset_failed',
  'manual_takeover_notify_failed',
]);

export const ALLOWED_KEYS = new Set([
  'transitionType',
  'conversationId',
  'handoffId',
  'correlationId',
  'previousStatus',
  'newStatus',
  'reasonCode',
  'actorKind',
  'actorAgentId',
  'outcome',
  'errorCode',
  'durationMs',
  'statusVersion',
  'handoffCreated',
  'reentryArmed',
  'resolvedHandoffCount',
  'resolvedHandoffIds',
  'endedSessionCount',
  'runtimeReset',
  'runtimeResetFailed',
  'resumeNodeKey',
  'reentryAction',
  'nodeKey',
  'replayed',
]);

export const LEGACY_SAFE_KEYS = new Set([
  'conversationId',
  'correlationId',
  'previousStatus',
  'newStatus',
  'reasonCode',
  'reentryAction',
  'outcome',
  'errorCode',
  'resolvedHandoffCount',
  'resolvedHandoffIds',
  'endedSessionCount',
  'reentryArmed',
  'runtimeReset',
  'runtimeResetFailed',
  'resumeNodeKey',
  'nodeKey',
  'previousNodeKey',
]);

export const AUXILIARY_SAFE_KEYS = new Set([
  'conversationId',
  'correlationId',
  'errorCode',
  'outcome',
]);

/** @type {Set<string>} */
export const CONTROLLED_REASON_CODES = new Set(Object.values(REASON_CODES));

export const ALLOWED_ACTOR_KIND = new Set(['bot', 'operator', 'system']);

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PROVIDER_SID_REGEX = /^SM[0-9a-f]{32}$/i;
export const LOG_CORRELATION_NAMESPACE = 'din435:correlation:v1:';
