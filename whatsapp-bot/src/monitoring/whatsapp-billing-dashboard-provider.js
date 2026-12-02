import { config } from '../config.js';
import { getWhatsAppCostAudit } from './whatsapp-cost-audit.service.js';
import { resolveSqlCostEstimatesForMetrics } from './whatsapp-sql-cost-estimates.js';
import {
  buildUsageCacheKey,
  dedupeBillingFetch,
  getCachedTwilioBalance,
  getCachedTwilioUsage,
  setCachedTwilioBalance,
  setCachedTwilioUsage,
} from './whatsapp-billing-cache.js';
import { fetchTwilioUsageRecords } from './twilio-usage.client.js';
import { collectTwilioSnapshot } from './twilio-monitor.client.js';

export async function resolveProviderLayer(input) {
  const { fetchUsage, usageWindow, usageRequest, twilioRequest, usageCacheKey } = input;
  const externalAllowed = fetchUsage && config.monitoringTwilioEnabled;
  if (!externalAllowed) {
    return {
      usage: getCachedTwilioUsage(usageCacheKey),
      balance: getCachedTwilioBalance(),
      externalFetch: false,
      stale: false,
      usageCacheKey,
    };
  }

  let usagePayload = getCachedTwilioUsage(usageCacheKey);
  let balancePayload = getCachedTwilioBalance();
  const stale = Boolean(usagePayload?.stale || balancePayload?.stale);

  if ((!usagePayload || usagePayload.stale) && usageWindow?.startDate && usageWindow?.endDate) {
    const usage = await dedupeBillingFetch('usage', () => fetchTwilioUsageRecords({
      accountSid: config.twilioAccountSid,
      authToken: config.twilioAuthToken,
      startDate: usageWindow.startDate,
      endDate: usageWindow.endDate,
      request: usageRequest,
    }), usageCacheKey);
    if (usage.ok) {
      usagePayload = usage;
      setCachedTwilioUsage(usageCacheKey, usage);
    }
  }

  if (!balancePayload || balancePayload.stale) {
    const snapshot = await dedupeBillingFetch('balance', () => collectTwilioSnapshot({
      accountSid: config.twilioAccountSid,
      authToken: config.twilioAuthToken,
      fromAddress: config.twilioWhatsappFrom,
      request: twilioRequest,
    }));
    if (snapshot.ok) {
      balancePayload = { usd: snapshot.balance, currency: snapshot.currency, checkedAt: new Date().toISOString() };
      setCachedTwilioBalance(balancePayload);
    }
  }

  return { usage: usagePayload, balance: balancePayload, externalFetch: true, stale, usageCacheKey };
}

export async function loadEstimatesAndProvider(options, days, asOf, fetchUsage, metrics, audit) {
  const { estimatesPack, monthServiceKnown, priorMonthProxy } = metrics
    ? await resolveSqlCostEstimatesForMetrics(metrics)
    : { estimatesPack: { daily: [], finalFreeTierUsed: null }, monthServiceKnown: false, priorMonthProxy: { count: null, quality: 'unavailable' } };

  const windowForUsage = metrics?.window || audit.window;
  const usageWindow = windowForUsage?.startDayAr && windowForUsage?.endDayAr
    ? { startDate: windowForUsage.startDayAr, endDate: windowForUsage.endDayAr }
    : null;
  const usageCacheKey = usageWindow
    ? buildUsageCacheKey({
      accountSid: config.twilioAccountSid,
      startDate: usageWindow.startDate,
      endDate: usageWindow.endDate,
    })
    : null;

  const providerLayer = await resolveProviderLayer({
    days,
    asOf,
    fetchUsage,
    usageWindow,
    usageRequest: options.usageRequest,
    twilioRequest: options.twilioRequest,
    usageCacheKey,
  });

  let providerDaily = [];
  let providerTotals = null;
  let reconciliation = audit.reconciliation;
  if (providerLayer.usage?.summary) {
    providerDaily = providerLayer.usage.summary.daily || [];
    providerTotals = {
      accountTotalUsd: providerLayer.usage.summary.accountTotalUsd,
      whatsappSubtotalUsd: providerLayer.usage.summary.whatsappSubtotalUsd,
      twilioUsd: providerLayer.usage.summary.whatsappTwilioPlatformUsd,
      metaUsd: providerLayer.usage.summary.whatsappMetaPassthroughUsd,
      quality: 'confirmed_provider',
      billingCompleteness: providerLayer.usage.summary.billingCompleteness,
      currency: providerLayer.usage.summary.currency || 'USD',
      periodStart: usageWindow?.startDate || null,
      periodEnd: usageWindow?.endDate || null,
      scope: 'whatsapp_subaccount',
    };
    const auditWithUsage = await getWhatsAppCostAudit({
      days,
      asOf,
      fetchUsage: false,
      metricsOverride: metrics,
      usageRequest: options.usageRequest,
    });
    reconciliation = {
      ...audit.reconciliation,
      ...auditWithUsage.reconciliation,
      providerUsageAvailable: true,
    };
  }

  return {
    estimatesPack,
    monthServiceKnown,
    priorMonthProxy,
    providerLayer,
    providerDaily,
    providerTotals,
    reconciliation,
  };
}
