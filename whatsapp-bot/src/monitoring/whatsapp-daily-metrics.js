import { isConversationDbEnabled } from '../db/index.js';
import whatsappDailyMetricsRepository from '../repositories/whatsapp-daily-metrics.repository.js';

/** Presentación operativa (día civil Argentina). `created_at` / `status_at` se interpretan como UTC. */
export const ARGENTINA_PRESENTATION_TZ = 'Argentina Standard Time';

export const TEMPLATE_METRIC_LIMITATION = {
  available: false,
  reason: 'NO_TEMPLATE_DIMENSION_IN_SCHEMA',
};

const MIN_DAYS = 1;
const MAX_DAYS = 90;
const DEFAULT_DAYS = 30;

function withArgentinaTz(params) {
  return [...params, ARGENTINA_PRESENTATION_TZ];
}

/**
 * Identidad sintética del outbound TwiML por turno ({inboundSid}:outbound o hash `out_…`).
 * No debe tratarse como SID Twilio facturable ni unirse a `message_delivery_status`.
 */
export function isSyntheticTwilioOutboundProviderMessageId(providerMessageId) {
  if (providerMessageId == null || providerMessageId === '') return false;
  const value = String(providerMessageId);
  if (value.endsWith(':outbound')) return true;
  if (value.startsWith('out_')) return true;
  return false;
}

export function clampMetricsDays(days) {
  const numeric = Number(days);
  if (!Number.isFinite(numeric)) return DEFAULT_DAYS;
  return Math.min(Math.max(Math.trunc(numeric), MIN_DAYS), MAX_DAYS);
}

function normalizeCount(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function mapDailyMessageRow(row) {
  const inbound = normalizeCount(row.inbound);
  const outboundBot = normalizeCount(row.outbound_bot);
  const outboundAgent = normalizeCount(row.outbound_agent);
  const outboundSystem = normalizeCount(row.outbound_system);
  return {
    dayAr: row.day_ar,
    inbound,
    outbound: normalizeCount(row.outbound),
    outboundBot,
    outboundAgent,
    outboundSystem,
    /** Saliente WhatsApp app: bot + agent; excluye eventos `system` (no transporte WA). */
    whatsappOutbound: outboundBot + outboundAgent,
    uniqueConversations: normalizeCount(row.unique_conversations),
  };
}

export function mapDeliveryStatusRow(row) {
  return {
    dayAr: row.day_ar,
    status: String(row.status || '').toLowerCase(),
    sidCount: normalizeCount(row.sid_count),
  };
}

export function mapMetricsWindowRow(row) {
  if (!row) return null;
  return {
    startDayAr: row.start_day_ar,
    endDayAr: row.end_day_ar,
    startUtc: row.start_utc,
    endUtcExclusive: row.end_utc_exclusive,
    presentationTimeZone: ARGENTINA_PRESENTATION_TZ,
    storageTimeZone: 'UTC',
  };
}

/**
 * Métricas diarias persistidas en SQL (no usage Twilio). Conteos = filas de mensaje / filas de SID.
 * @param {import('../types/monitoring-options.js').WhatsAppMetricsDayRange} range
 */
export async function getDailyWhatsAppMetricsForDayRange({ startDayAr, endDayAr, asOf = new Date() }) {
  if (!isConversationDbEnabled()) {
    throw new Error('Conversation database is not enabled');
  }
  if (!startDayAr || !endDayAr) {
    throw new Error('startDayAr and endDayAr are required');
  }
  const params = withArgentinaTz([startDayAr, endDayAr]);
  const [windowResult, dailyResult] = await Promise.all([
    whatsappDailyMetricsRepository.queryRangeWindow(params),
    whatsappDailyMetricsRepository.queryDailyMessagesRange(params),
  ]);
  return {
    window: mapMetricsWindowRow(windowResult.rows[0]),
    days: null,
    asOfUtc: asOf.toISOString(),
    definitions: {
      messageRows:
        'COUNT de filas dbo.conversation_messages con join whatsapp/twilio; dedupe en insert por (provider, provider_message_id).',
      whatsappOutbound: 'outbound bot + agent; excluye sender_type system.',
    },
    templates: TEMPLATE_METRIC_LIMITATION,
    daily: dailyResult.rows.map(mapDailyMessageRow),
    deliveryByDay: [],
  };
}

export async function getDailyWhatsAppMetrics(options = {}) {
  if (!isConversationDbEnabled()) {
    throw new Error('Conversation database is not enabled');
  }
  const days = clampMetricsDays(options.days);
  const asOf = options.asOf instanceof Date ? options.asOf : new Date();

  const params = withArgentinaTz([asOf, days]);
  const [windowResult, dailyResult, deliveryResult] = await Promise.all([
    whatsappDailyMetricsRepository.queryWindow(params),
    whatsappDailyMetricsRepository.queryDailyMessages(params),
    whatsappDailyMetricsRepository.queryDeliveryByDay(params),
  ]);

  return {
    window: mapMetricsWindowRow(windowResult.rows[0]),
    days,
    asOfUtc: asOf.toISOString(),
    definitions: {
      messageRows:
        'COUNT de filas dbo.conversation_messages con join whatsapp/twilio; dedupe en insert por (provider, provider_message_id).',
      whatsappOutbound: 'outbound bot + agent; excluye sender_type system.',
      deliverySidCount:
        'COUNT de filas dbo.message_delivery_status (un SID Twilio real por PK); no incluye provider_message_id sintéticos TwiML (:outbound / out_*).',
      uniqueConversations: 'DISTINCT conversation_id con actividad ese día AR.',
    },
    templates: TEMPLATE_METRIC_LIMITATION,
    daily: dailyResult.rows.map(mapDailyMessageRow),
    deliveryByDay: deliveryResult.rows.map(mapDeliveryStatusRow),
  };
}

export default {
  ARGENTINA_PRESENTATION_TZ,
  TEMPLATE_METRIC_LIMITATION,
  clampMetricsDays,
  getDailyWhatsAppMetrics,
  getDailyWhatsAppMetricsForDayRange,
  isSyntheticTwilioOutboundProviderMessageId,
  mapDailyMessageRow,
  mapDeliveryStatusRow,
  mapMetricsWindowRow,
};
