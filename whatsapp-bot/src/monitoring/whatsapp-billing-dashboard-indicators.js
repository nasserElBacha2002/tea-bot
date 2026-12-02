function qualityOf(providerValue, estimatedValue, estimatedLabel, missingLabel) {
  if (providerValue != null) return 'confirmed_provider';
  if (estimatedValue != null) return estimatedLabel;
  return missingLabel;
}

export function buildDashboardIndicators(input) {
  const {
    estimatedSummary, providerTwilio, providerMeta, providerTotal, freeTierMonth, balanceIndicators,
  } = input;
  return {
    messagesReceived: estimatedSummary.inbound,
    messagesSent: estimatedSummary.outbound,
    twilioCostUsd: providerTwilio ?? estimatedSummary.twilioEstimatedUsd,
    twilioCostQuality: qualityOf(providerTwilio, estimatedSummary.twilioEstimatedUsd, 'estimated_sql_proxy', 'unavailable'),
    metaCostUsd: providerMeta ?? estimatedSummary.metaEstimatedUsd,
    metaCostQuality: qualityOf(providerMeta, estimatedSummary.metaEstimatedUsd, 'estimated_sql_proxy', 'non_determinable'),
    knownSubtotalUsd: providerTotal ?? estimatedSummary.knownSubtotalUsd,
    totalCostUsd: providerTotal ?? estimatedSummary.totalEstimatedUsd,
    totalCostCompleteness: providerTotal != null ? 'confirmed_provider' : estimatedSummary.totalCompleteness,
    avgDailyUsd: estimatedSummary.avgDailyUsd,
    avgPerMessageUsd: estimatedSummary.avgPerMessageUsd,
    automaticMessages: estimatedSummary.outboundBot,
    manualMessages: estimatedSummary.outboundAgent,
    costAutomaticUsd: null,
    costManualUsd: null,
    costAutomaticQuality: 'non_determinable_without_template_dimension',
    costManualQuality: 'non_determinable_without_template_dimension',
    freeTier: freeTierMonth,
    balance: balanceIndicators,
    projectedMonthlyUsd: estimatedSummary.avgDailyUsd == null
      ? null
      : Math.round(estimatedSummary.avgDailyUsd * 30 * 10000) / 10000,
  };
}

export function buildDashboardCharts(mergedDaily) {
  return {
    dailyCosts: mergedDaily.map((row) => ({
      dayAr: row.dayAr,
      twilioEstimatedUsd: row.twilioEstimatedUsd,
      metaEstimatedUsd: row.metaEstimatedUsd,
      totalEstimatedUsd: row.totalEstimatedUsd,
      twilioConfirmedUsd: row.twilioConfirmedUsd,
      metaConfirmedUsd: row.metaConfirmedUsd,
      totalConfirmedUsd: row.totalConfirmedUsd,
    })),
    dailyMessages: mergedDaily.map((row) => ({
      dayAr: row.dayAr,
      inbound: row.inbound,
      outbound: row.outbound,
      outboundBot: row.outboundBot,
      outboundAgent: row.outboundAgent,
    })),
  };
}

export function buildReconciliationBlock(input) {
  const { reconciliation, comparable, estimatedSummary, providerTotal, audit } = input;
  return {
    status: reconciliation?.status || 'pending',
    estimatedVsProvider: {
      comparable,
      estimatedTotalUsd: estimatedSummary.knownSubtotalUsd ?? estimatedSummary.totalEstimatedUsd,
      providerTotalUsd: providerTotal,
      absoluteDeltaUsd: comparable && providerTotal != null && estimatedSummary.knownSubtotalUsd != null
        ? Math.round((providerTotal - estimatedSummary.knownSubtotalUsd) * 10000) / 10000
        : null,
      quality: comparable ? 'estimated_vs_confirmed' : providerTotal == null ? 'provider_missing' : 'period_or_scope_mismatch',
      note: 'No presentar estimaciones como importes facturados.',
    },
    doubleCountingGuard: audit.reconciliation?.doubleCountingGuard,
  };
}
