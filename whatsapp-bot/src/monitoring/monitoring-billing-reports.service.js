import { getWhatsAppCostAudit } from './whatsapp-cost-audit.service.js';
import { billingDailyToCsv, getWhatsAppBillingDashboard } from './whatsapp-billing-dashboard.service.js';

export function loadWhatsAppCostAudit({ days, asOf, fetchUsage, window = undefined }) {
  return getWhatsAppCostAudit({ days, asOf, fetchUsage, effectiveWindow: window });
}

export function loadWhatsAppBillingDashboard({ days, asOf, period, fetchUsage = undefined, persistAggregates = undefined, window = undefined }) {
  return getWhatsAppBillingDashboard({
    days,
    asOf,
    period,
    fetchUsage,
    persistAggregates: persistAggregates === true,
    effectiveWindow: window,
  });
}

export async function loadWhatsAppBillingCsv({ days, asOf, period, window = undefined }) {
  const dashboard = await getWhatsAppBillingDashboard({
    days,
    asOf,
    period,
    fetchUsage: false,
    effectiveWindow: window,
  });
  return billingDailyToCsv(dashboard.table?.daily || []);
}
