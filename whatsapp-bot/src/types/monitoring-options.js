/**
 * @typedef {object} WhatsAppMetricsDayRange
 * @property {string} startDayAr
 * @property {string} endDayAr
 * @property {Date} [asOf]
 */

/**
 * @typedef {object} WhatsAppCostAuditOptions
 * @property {number} [days]
 * @property {Date} [asOf]
 * @property {boolean} [fetchUsage]
 * @property {object} [metricsOverride]
 * @property {{ startDayAr?: string, endDayAr?: string }} [effectiveWindow]
 * @property {((config: object) => Promise<object>) | undefined} [usageRequest]
 * @property {((config: object) => Promise<object>) | undefined} [twilioRequest]
 * @property {object} [sqlPriorMonthProxy]
 */

export {};