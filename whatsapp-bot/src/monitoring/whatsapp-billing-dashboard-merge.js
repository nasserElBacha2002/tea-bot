function firstPresent(primary, fallback) {
  if (primary == null) return fallback;
  return primary;
}

function nested(root, keys) {
  let cur = root;
  for (const key of keys) {
    if (cur == null) return null;
    cur = cur[key];
  }
  return cur == null ? null : cur;
}

function mergeOneDailyRow(msgRow, est, prov) {
  return {
    dayAr: msgRow.dayAr,
    inbound: msgRow.inbound,
    outbound: msgRow.whatsappOutbound,
    outboundBot: msgRow.outboundBot,
    outboundAgent: msgRow.outboundAgent,
    freeService: nested(est, ['costs', 'metaServiceFreeTier', 'freeAppliedInDay']),
    billableService: nested(est, ['costs', 'metaServiceFreeTier', 'billableInDay']),
    twilioEstimatedUsd: nested(est, ['costs', 'twilioEstimatedUsd']),
    metaEstimatedUsd: nested(est, ['costs', 'metaEstimatedUsd']),
    totalEstimatedUsd: nested(est, ['costs', 'totalEstimatedUsd']),
    twilioConfirmedUsd: nested(prov, ['twilioUsd']),
    metaConfirmedUsd: nested(prov, ['metaUsd']),
    totalConfirmedUsd: nested(prov, ['whatsappSubtotalUsd']),
    twilioQuality: prov ? prov.twilioQuality : nested(est, ['costs', 'twilioEstimatedQuality']),
    metaQuality: prov ? prov.metaQuality : nested(est, ['costs', 'metaEstimatedQuality']),
    totalQuality: firstPresent(nested(prov, ['subtotalQuality']), nested(est, ['costs', 'totalEstimatedQuality'])),
  };
}

export function mergeDailyRows(sqlDaily, estimates, providerDaily) {
  const providerByDay = new Map((providerDaily || []).map((row) => [row.usageStartDate, row]));
  return (sqlDaily || []).map((msgRow) =>
    mergeOneDailyRow(msgRow, estimates.find((e) => e.dayAr === msgRow.dayAr), providerByDay.get(msgRow.dayAr)));
}

function overlayOneDailyRow(row, hist) {
  if (!hist) return row;
  const twilioConfirmed = row.twilioConfirmedUsd != null ? row.twilioConfirmedUsd : hist.twilioConfirmedUsd;
  const metaConfirmed = row.metaConfirmedUsd != null ? row.metaConfirmedUsd : hist.metaConfirmedUsd;
  return {
    ...row,
    twilioConfirmedUsd: twilioConfirmed,
    metaConfirmedUsd: metaConfirmed,
    totalConfirmedUsd: row.totalConfirmedUsd != null ? row.totalConfirmedUsd : hist.totalConfirmedUsd,
    twilioEstimatedUsd: row.twilioEstimatedUsd != null ? row.twilioEstimatedUsd : hist.twilioEstimatedUsd,
    metaEstimatedUsd: row.metaEstimatedUsd != null ? row.metaEstimatedUsd : hist.metaEstimatedUsd,
    totalEstimatedUsd: row.totalEstimatedUsd != null ? row.totalEstimatedUsd : hist.totalEstimatedUsd,
    twilioQuality: twilioConfirmed != null ? 'confirmed_provider' : row.twilioQuality,
    metaQuality: metaConfirmed != null ? 'confirmed_provider' : row.metaQuality,
    persistedHistorical: true,
  };
}

export function overlayHistoricalDaily(mergedDaily, storedRows) {
  return mergedDaily.map((row) => overlayOneDailyRow(row, storedRows.find((stored) => stored.dayAr === row.dayAr)));
}

export function isReconciliationComparable(estimatedSummary, providerTotals, effectivePeriod) {
  if (!providerTotals) return false;
  if (!effectivePeriod?.startDayAr || !effectivePeriod?.endDayAr) return false;
  if (providerTotals.scope && providerTotals.scope !== 'whatsapp_subaccount') return false;
  if (providerTotals.currency && providerTotals.currency !== 'USD') return false;
  return providerTotals.periodStart === effectivePeriod.startDayAr
    && providerTotals.periodEnd === effectivePeriod.endDayAr;
}
