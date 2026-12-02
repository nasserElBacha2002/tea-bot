import { getWhatsAppCostAudit } from './whatsapp-cost-audit.service.js';
import {
  attachHistoricalRows,
  loadDashboardMetrics,
  resolveEffectiveWindow,
} from './whatsapp-billing-dashboard-load.js';
import {
  mergeDailyRows,
  overlayHistoricalDaily,
} from './whatsapp-billing-dashboard-merge.js';
import { loadEstimatesAndProvider } from './whatsapp-billing-dashboard-provider.js';
import {
  buildDashboardPayload,
  persistDailyAggregates,
} from './whatsapp-billing-dashboard-payload.js';

function csvEscape(value) {
  const text = value == null ? '' : String(value);
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function billingDailyToCsv(rows) {
  const header = [
    'day_ar', 'inbound', 'outbound', 'outbound_bot', 'outbound_agent',
    'free_service', 'billable_service',
    'twilio_estimated_usd', 'meta_estimated_usd', 'total_estimated_usd',
    'twilio_confirmed_usd', 'meta_confirmed_usd', 'total_confirmed_usd',
  ];
  const lines = [header.join(',')];
  for (const row of rows || []) {
    lines.push([
      row.dayAr,
      row.inbound,
      row.outbound,
      row.outboundBot,
      row.outboundAgent,
      row.freeService,
      row.billableService,
      row.twilioEstimatedUsd,
      row.metaEstimatedUsd,
      row.totalEstimatedUsd,
      row.twilioConfirmedUsd,
      row.metaConfirmedUsd,
      row.totalConfirmedUsd,
    ].map(csvEscape).join(','));
  }
  return `${lines.join('\n')}\n`;
}

/**
 * @typedef {object} WhatsAppBillingDashboardOptions
 * @property {number} [days]
 * @property {Date} [asOf]
 * @property {boolean} [fetchUsage]
 * @property {boolean} [persistAggregates]
 * @property {string} [period]
 * @property {{ startDayAr?: string, endDayAr?: string }} [effectiveWindow]
 * @property {{ startDayAr?: string, endDayAr?: string }} [windowOverride]
 * @property {object} [metricsOverride]
 * @property {((config: object) => Promise<object>) | undefined} [usageRequest]
 * @property {((config: object) => Promise<object>) | undefined} [twilioRequest]
 */

/**
 * @param {WhatsAppBillingDashboardOptions} [options]
 */
export async function getWhatsAppBillingDashboard(options = {}) {
  const days = options.days ?? 7;
  const asOf = options.asOf instanceof Date ? options.asOf : new Date();
  const fetchUsage = options.fetchUsage === true;
  const effectiveWindow = resolveEffectiveWindow(options);
  let metrics = await loadDashboardMetrics(options, days, asOf, effectiveWindow);
  const historical = await attachHistoricalRows(metrics);
  metrics = historical.metrics;
  const storedRows = historical.storedRows;

  const audit = await getWhatsAppCostAudit({
    days,
    asOf,
    fetchUsage: false,
    metricsOverride: metrics,
    usageRequest: options.usageRequest,
    twilioRequest: options.twilioRequest,
  });

  const packed = await loadEstimatesAndProvider(options, days, asOf, fetchUsage, metrics, audit);
  const mergedDaily = overlayHistoricalDaily(
    mergeDailyRows(metrics?.daily || [], packed.estimatesPack.daily, packed.providerDaily),
    storedRows,
  );
  await persistDailyAggregates(options, mergedDaily, packed.providerDaily, packed.reconciliation);
  return buildDashboardPayload({
    options,
    days,
    asOf,
    metrics,
    audit,
    mergedDaily,
    estimatesPack: packed.estimatesPack,
    monthServiceKnown: packed.monthServiceKnown,
    priorMonthProxy: packed.priorMonthProxy,
    providerLayer: packed.providerLayer,
    providerTotals: packed.providerTotals,
    reconciliation: packed.reconciliation,
  });
}

export default {
  billingDailyToCsv,
  getWhatsAppBillingDashboard,
};
