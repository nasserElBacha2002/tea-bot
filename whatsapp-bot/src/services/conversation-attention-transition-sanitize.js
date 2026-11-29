import {
  CONTROLLED_REASON_CODES,
  OPERATIONAL_ERROR_CODES,
  REENTRY_ACTION_CODES,
  TECHNICAL_ERROR_CODES,
} from './conversation-attention-transition-codes.js';
import { resolveLoggingCorrelationId } from './conversation-attention-transition-correlation.js';
import { sanitizeUuid } from './conversation-attention-transition-identity.js';

function sanitizeCorrelationId(value) {
  return resolveLoggingCorrelationId(value);
}

function sanitizeReentryAction(value) {
  const text = value == null ? null : String(value).trim();
  if (!text || !REENTRY_ACTION_CODES.has(text)) return null;
  return text;
}

function sanitizeErrorCode(value) {
  const text = value == null ? null : String(value).trim();
  if (!text) return null;
  if (TECHNICAL_ERROR_CODES.has(text)) return text;
  if (OPERATIONAL_ERROR_CODES.has(text)) return text;
  return null;
}

function sanitizeReasonCode(value) {
  const code = value == null ? null : String(value).trim();
  if (!code || !CONTROLLED_REASON_CODES.has(code)) return null;
  return code;
}

/**
 * @returns {boolean} true si la clave pertenece a este grupo
 */
export function applyCodeField(event, key, value) {
  if (key === 'reasonCode') {
    const code = sanitizeReasonCode(value);
    if (code) event.reasonCode = code;
    return true;
  }
  if (key === 'errorCode') {
    const code = sanitizeErrorCode(value);
    if (code) event.errorCode = code;
    return true;
  }
  if (key === 'correlationId') {
    const id = sanitizeCorrelationId(value) || sanitizeUuid(value);
    if (id) event.correlationId = id;
    return true;
  }
  if (key === 'reentryAction') {
    const action = sanitizeReentryAction(value);
    if (action) event.reentryAction = action;
    return true;
  }
  return false;
}
