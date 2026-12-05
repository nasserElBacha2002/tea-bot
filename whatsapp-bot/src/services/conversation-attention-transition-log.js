/**
 * Logs estructurados stdout para transiciones bot ↔ operador (DIN-435).
 * Fallos de logging no deben afectar la operación de negocio.
 */

export {
  ERROR_CODES,
  OUTCOMES,
  REASON_CODES,
  TRANSITION_TYPES,
} from './conversation-attention-transition-codes.js';
export {
  correlationFromInboundEvent,
  ensureCorrelationId,
  internalLoggingCorrelationId,
  outcomeFromError,
  reasonCodeForHandoff,
  reasonCodeForReentry,
} from './conversation-attention-transition-correlation.js';

import {
  AUXILIARY_LEGACY_EVENTS,
  AUXILIARY_SAFE_KEYS,
  LEGACY_SAFE_KEYS,
} from './conversation-attention-transition-codes.js';
import { ensureCorrelationId } from './conversation-attention-transition-correlation.js';
import { sanitizePayload } from './conversation-attention-transition-payload.js';
import { persistAttentionTransitionAudit } from './conversation-attention-transition-audit.js';

function reportLogFailure(scope, error) {
  console.error(`[attention-transition] ${scope}`, error instanceof Error ? error.message : 'unknown');
}

/**
 * @param {Record<string, unknown>} payload
 */
export function logAttentionTransition(payload) {
  try {
    const body = sanitizePayload(payload);
    if (!body.transitionType || !body.outcome) return;
    if (!body.correlationId) {
      body.correlationId = ensureCorrelationId();
    }
    console.log(JSON.stringify({
      event: 'conversation_attention_transition',
      ...body,
    }));
    void persistAttentionTransitionAudit(body);
  } catch (error) {
    reportLogFailure('transition', error);
  }
}

/**
 * Compatibilidad con consumidores que escuchan eventos históricos (sin PII).
 * @param {string} legacyEvent
 * @param {Record<string, unknown>} payload
 */
export function logLegacyAttentionEvent(legacyEvent, payload = {}) {
  try {
    const allowedLegacy = new Set([
      'conversation_returned_to_bot',
      'conversation_runtime_reset_failed',
      'conversation_legacy_state_normalized',
      'reentry_inbound',
      'reentry_legacy_rollback',
      'reentry_historical_flow_unavailable',
      'reentry_runtime_reset_failed',
      'reentry_resume_flow_unavailable',
    ]);
    const event = legacyEvent == null ? null : String(legacyEvent).trim();
    if (!event || !allowedLegacy.has(event)) return;
    console.log(JSON.stringify({
      event,
      ...sanitizePayload(payload, LEGACY_SAFE_KEYS),
    }));
  } catch (error) {
    reportLogFailure('legacy', error);
  }
}

/**
 * Eventos auxiliares históricos (sin mensajes crudos ni PII).
 * @param {string} legacyEvent
 * @param {Record<string, unknown>} payload
 */
export function logAuxiliaryAttentionEvent(legacyEvent, payload = {}) {
  try {
    const event = legacyEvent == null ? null : String(legacyEvent).trim();
    if (!event || !AUXILIARY_LEGACY_EVENTS.has(event)) return;
    const safe = sanitizePayload(payload, AUXILIARY_SAFE_KEYS);
    console.log(JSON.stringify({ event, ...safe }));
  } catch (error) {
    reportLogFailure('auxiliary', error);
  }
}

/**
 * Captura líneas de log en tests (sin tocar console global permanentemente).
 * @param {() => Promise<void>} fn
 */
export async function captureAttentionTransitionLogs(fn) {
  const lines = await captureStructuredLines(fn);
  return lines
    .map((line) => parseLogLine(line))
    .filter((row) => row?.event === 'conversation_attention_transition');
}

/**
 * @param {() => Promise<void>} fn
 */
export async function captureAllStructuredLogs(fn) {
  const lines = await captureStructuredLines(fn);
  return lines
    .map((line) => parseLogLine(line))
    .filter(Boolean);
}

async function captureStructuredLines(fn) {
  const lines = [];
  const original = console.log;
  console.log = (...args) => {
    for (const arg of args) {
      if (typeof arg === 'string') lines.push(arg);
    }
  };
  try {
    await fn();
  } finally {
    console.log = original;
  }
  return lines;
}

function parseLogLine(line) {
  try {
    return JSON.parse(line);
  } catch {
    // Skip a malformed log line so valid neighboring entries can still be read.
    return null;
  }
}
