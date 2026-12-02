import { isConversationDbEnabled } from '../db/index.js';
import { getDailyWhatsAppMetrics, getDailyWhatsAppMetricsForDayRange } from './whatsapp-daily-metrics.js';
import { dayArToUtcBounds } from './whatsapp-effective-period.js';
import { listBillingDailyAggregates } from './whatsapp-billing.repository.js';
import { mergeSqlWithHistorical } from './whatsapp-billing-historical.js';

export function resolveEffectiveWindow(options) {
  if (options.effectiveWindow) return options.effectiveWindow;
  if (options.windowOverride?.startDayAr && options.windowOverride?.endDayAr) {
    return dayArToUtcBounds(options.windowOverride.startDayAr, options.windowOverride.endDayAr);
  }
  return null;
}

export async function loadDashboardMetrics(options, days, asOf, effectiveWindow) {
  let metrics = null;
  if (options.metricsOverride) {
    metrics = options.metricsOverride;
  } else if (isConversationDbEnabled() && effectiveWindow?.startDayAr && effectiveWindow?.endDayAr) {
    metrics = await getDailyWhatsAppMetricsForDayRange({
      startDayAr: effectiveWindow.startDayAr,
      endDayAr: effectiveWindow.endDayAr,
      asOf,
    });
  } else if (isConversationDbEnabled()) {
    metrics = await getDailyWhatsAppMetrics({ days, asOf });
  }

  const mergedWindow = effectiveWindow
    ? { ...metrics?.window, ...effectiveWindow }
    : metrics?.window;
  if (mergedWindow) {
    metrics = { ...(metrics || {}), window: mergedWindow };
  }
  return metrics;
}

export async function attachHistoricalRows(metrics) {
  let storedRows = [];
  if (!(metrics?.window?.startDayAr && metrics?.window?.endDayAr && isConversationDbEnabled())) {
    return { metrics, storedRows };
  }
  const stored = await listBillingDailyAggregates(metrics.window.startDayAr, metrics.window.endDayAr);
  if (stored.available) storedRows = stored.rows;
  if (storedRows.length > 0) {
    metrics = {
      ...(metrics || {}),
      daily: mergeSqlWithHistorical(metrics?.daily, storedRows),
    };
  }
  return { metrics, storedRows };
}
