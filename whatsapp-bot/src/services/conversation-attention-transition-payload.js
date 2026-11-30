import {
  ALLOWED_ACTOR_KIND,
  ALLOWED_KEYS,
  OUTCOMES,
  TRANSITION_TYPES,
} from './conversation-attention-transition-codes.js';
import { applyIdentityField } from './conversation-attention-transition-identity.js';
import { applyCodeField } from './conversation-attention-transition-sanitize.js';

function applyMetricField(event, key, value) {
  if (key === 'actorKind') {
    const kind = value == null ? null : String(value).trim();
    if (kind && ALLOWED_ACTOR_KIND.has(kind)) event.actorKind = kind;
    return true;
  }
  if (key === 'durationMs' || key === 'statusVersion' || key === 'resolvedHandoffCount'
    || key === 'endedSessionCount') {
    if (value == null) return true;
    const num = Number(value);
    if (Number.isFinite(num)) event[key] = Math.round(num);
    return true;
  }
  if (key === 'handoffCreated' || key === 'reentryArmed' || key === 'runtimeReset'
    || key === 'runtimeResetFailed' || key === 'replayed') {
    event[key] = Boolean(value);
    return true;
  }
  return false;
}

function applyEnumField(event, key, value) {
  if (key === 'transitionType') {
    if (Object.values(TRANSITION_TYPES).includes(value)) event.transitionType = value;
    return true;
  }
  if (key === 'outcome') {
    if (Object.values(OUTCOMES).includes(value)) event.outcome = value;
    return true;
  }
  return false;
}

export function sanitizePayload(raw, allowed = ALLOWED_KEYS) {
  if (!raw || typeof raw !== 'object') return {};
  const event = {};
  for (const key of allowed) {
    if (!(key in raw)) continue;
    const value = raw[key];
    if (value === undefined) continue;
    if (applyCodeField(event, key, value)) continue;
    if (applyIdentityField(event, key, value)) continue;
    if (applyMetricField(event, key, value)) continue;
    applyEnumField(event, key, value);
  }
  return event;
}
