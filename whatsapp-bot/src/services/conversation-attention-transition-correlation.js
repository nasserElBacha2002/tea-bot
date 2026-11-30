import crypto from 'node:crypto';
import {
  ERROR_CODES,
  LOG_CORRELATION_NAMESPACE,
  OPERATIONAL_ERROR_CODES,
  OUTCOMES,
  PROVIDER_SID_REGEX,
  REASON_CODES,
  TECHNICAL_ERROR_CODES,
  UUID_REGEX,
} from './conversation-attention-transition-codes.js';

export function isTrustedLoggingCorrelationId(value) {
  const text = value == null ? null : String(value).trim();
  if (!text) return null;
  if (UUID_REGEX.test(text)) return text.toLowerCase();
  if (PROVIDER_SID_REGEX.test(text)) return text;
  return null;
}

/**
 * UUID determinístico para logs; no expone valores crudos del cliente.
 * @param {string} raw
 */
export function internalLoggingCorrelationId(raw) {
  const text = String(raw).trim();
  const hash = crypto.createHash('sha256');
  hash.update(`${LOG_CORRELATION_NAMESPACE}${text}`);
  const digest = hash.digest();
  const bytes = Uint8Array.from(digest.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function resolveLoggingCorrelationId(value) {
  const trusted = isTrustedLoggingCorrelationId(value);
  if (trusted) return trusted;
  const text = value == null ? null : String(value).trim();
  if (!text) return null;
  return internalLoggingCorrelationId(text);
}

/**
 * @param {unknown} [value]
 */
export function ensureCorrelationId(value = null) {
  if (value == null) return crypto.randomUUID();
  if (typeof value === 'string') {
    return resolveLoggingCorrelationId(value) || crypto.randomUUID();
  }
  const fromInbound = correlationFromInboundEvent(value);
  return fromInbound || crypto.randomUUID();
}

/**
 * @param {{ messageId?: string, providerMessageId?: string, correlationId?: string }} [event]
 */
export function correlationFromInboundEvent(event = {}) {
  if (event.correlationId) {
    return resolveLoggingCorrelationId(event.correlationId);
  }
  if (event.messageId) return resolveLoggingCorrelationId(event.messageId);
  if (event.providerMessageId) return resolveLoggingCorrelationId(event.providerMessageId);
  return null;
}

/**
 * @param {unknown} terminalReason
 */
export function reasonCodeForHandoff(terminalReason) {
  if (terminalReason === 'fallback_handoff') return REASON_CODES.fallbackHandoff;
  return REASON_CODES.humanHandoff;
}

/**
 * @param {unknown} reason
 */
export function reasonCodeForReentry(reason) {
  const code = reason == null ? null : String(reason).trim();
  switch (code) {
    case 'replayed_effect':
      return REASON_CODES.reentryReplayed;
    case 'legacy_return':
      return REASON_CODES.reentryLegacyReturn;
    case 'inactivity':
      return REASON_CODES.reentryInactivity;
    case 'policy_legacy':
      return REASON_CODES.reentryPolicyLegacy;
    case 'new_handoff':
      return REASON_CODES.reentryHandoff;
    default:
      return REASON_CODES.reentryInbound;
  }
}

/**
 * @param {{ code?: string }} [error]
 */
export function outcomeFromError(error) {
  const raw = error?.code == null ? null : String(error.code).trim();
  if (!raw) {
    return { outcome: OUTCOMES.error, errorCode: ERROR_CODES.unexpectedFailure };
  }
  if (TECHNICAL_ERROR_CODES.has(raw)) {
    return { outcome: OUTCOMES.error, errorCode: raw };
  }
  if (OPERATIONAL_ERROR_CODES.has(raw)) {
    return { outcome: OUTCOMES.rejected, errorCode: raw };
  }
  return { outcome: OUTCOMES.error, errorCode: ERROR_CODES.unexpectedFailure };
}
