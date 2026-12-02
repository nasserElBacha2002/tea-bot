import { isConversationDbEnabled } from '../db/index.js';
import { config } from '../config.js';
import {
  buildBalanceIndicators,
  summarizeEstimatedCosts,
} from './whatsapp-cost-engine.js';
import { billingCacheMeta } from './whatsapp-billing-cache.js';
import { upsertBillingDailyAggregate } from './whatsapp-billing.repository.js';
import { isReconciliationComparable } from './whatsapp-billing-dashboard-merge.js';
import {
  buildDashboardCharts,
  buildDashboardIndicators,
  buildReconciliationBlock,
} from './whatsapp-billing-dashboard-indicators.js';

export function buildFreeTierMonth(estimatesPack, monthServiceKnown, priorMonthProxy) {
  return {
    allowance: 1000,
    consumedBeforeWindow: priorMonthProxy.count,
    consumedQuality: monthServiceKnown ? priorMonthProxy.quality : 'non_determinable',
    consumedAfterWindow: estimatesPack.finalFreeTierUsed,
    remaining: estimatesPack.finalFreeTierUsed == null
      ? null
      : Math.max(0, 1000 - estimatesPack.finalFreeTierUsed),
    percentConsumed: estimatesPack.finalFreeTierUsed == null
      ? null
      : Math.round((estimatesPack.finalFreeTierUsed / 1000) * 10000) / 100,
    resetNote: 'Reinicio mensual por número WhatsApp; no se reinicia al cambiar el filtro del dashboard.',
  };
}

export async function persistDailyAggregates(options, mergedDaily, providerDaily, reconciliation) {
  if (!(options.persistAggregates && isConversationDbEnabled())) return;
  for (const row of mergedDaily) {
    // eslint-disable-next-line no-await-in-loop
    await upsertBillingDailyAggregate({
      ...row,
      whatsappOutbound: row.outbound,
      freeService: row.freeService,
      billableService: row.billableService,
      dataSource: providerDaily.length ? 'mixed' : 'estimated_sql',
      reconciliationStatus: reconciliation?.status || 'pending',
    });
  }
}

function summarizeDashboardCosts(input) {
  const { estimatesPack, monthServiceKnown, priorMonthProxy, providerLayer, audit, providerTotals } = input;
  const estimatedSummary = summarizeEstimatedCosts(estimatesPack.daily);
  return {
    estimatedSummary,
    balanceIndicators: buildBalanceIndicators(providerLayer.balance?.usd ?? audit.prepaidBalance?.usd ?? null),
    freeTierMonth: buildFreeTierMonth(estimatesPack, monthServiceKnown, priorMonthProxy),
    providerTwilio: providerTotals?.twilioUsd ?? null,
    providerMeta: providerTotals?.metaUsd ?? null,
    providerTotal: providerTotals?.whatsappSubtotalUsd ?? null,
  };
}

export function buildDashboardPayload(input) {
  const {
    options, days, asOf, metrics, audit, mergedDaily, estimatesPack,
    monthServiceKnown, priorMonthProxy, providerLayer, providerTotals, reconciliation,
  } = input;
  const costs = summarizeDashboardCosts({
    estimatesPack, monthServiceKnown, priorMonthProxy, providerLayer, audit, providerTotals,
  });
  const effectivePeriod = {
    period: options.period || null,
    startDayAr: metrics?.window?.startDayAr || null,
    endDayAr: metrics?.window?.endDayAr || null,
    days: days ?? null,
  };
  const comparable = isReconciliationComparable(costs.estimatedSummary, providerTotals, effectivePeriod);
  const cache = billingCacheMeta(providerLayer.usageCacheKey);
  const provider = providerTotals
    ? { ...providerTotals, cache, stale: providerLayer.stale }
    : { quality: 'not_fetched', cache };
  return {
    generatedAt: new Date().toISOString(),
    monitoringEnabled: config.monitoringEnabled,
    externalBillingFetchEnabled: config.monitoringTwilioEnabled,
    period: options.period || null,
    days,
    asOfUtc: asOf.toISOString(),
    window: metrics?.window || audit.window,
    effectivePeriod,
    dataQuality: {
      sql: metrics ? 'available' : 'unavailable',
      estimatedCosts: 'estimated_sql_proxy',
      providerConfirmed: providerTotals ? 'confirmed_provider' : 'not_fetched',
      templates: audit.templates,
      rateCard: audit.rateCard,
    },
    indicators: buildDashboardIndicators({
      estimatedSummary: costs.estimatedSummary,
      providerTwilio: costs.providerTwilio,
      providerMeta: costs.providerMeta,
      providerTotal: costs.providerTotal,
      freeTierMonth: costs.freeTierMonth,
      balanceIndicators: costs.balanceIndicators,
    }),
    charts: buildDashboardCharts(mergedDaily),
    table: {
      daily: mergedDaily,
      csvNote: 'Exportación agregada sin PII; GET /api/monitoring/billing-dashboard.csv',
    },
    reconciliation: buildReconciliationBlock({
      reconciliation,
      comparable,
      estimatedSummary: costs.estimatedSummary,
      providerTotal: costs.providerTotal,
      audit,
    }),
    provider,
    limitations: audit.limitations,
  };
}
