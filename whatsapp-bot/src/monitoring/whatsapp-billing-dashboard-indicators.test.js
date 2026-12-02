import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDashboardCharts, buildDashboardIndicators } from './whatsapp-billing-dashboard-indicators.js';

test('buildDashboardIndicators usa confirmed_provider si hay importe del proveedor', () => {
  const indicators = buildDashboardIndicators({
    estimatedSummary: {
      inbound: 1,
      outbound: 2,
      twilioEstimatedUsd: 0.1,
      metaEstimatedUsd: 0.2,
      knownSubtotalUsd: 0.3,
      totalEstimatedUsd: 0.3,
      totalCompleteness: 'estimated',
      avgDailyUsd: 0.1,
      avgPerMessageUsd: 0.05,
      outboundBot: 1,
      outboundAgent: 1,
    },
    providerTwilio: 1,
    providerMeta: 2,
    providerTotal: 3,
    freeTierMonth: { allowance: 1000 },
    balanceIndicators: { usd: 10 },
  });
  assert.equal(indicators.twilioCostQuality, 'confirmed_provider');
  assert.equal(indicators.totalCostUsd, 3);
});

test('buildDashboardCharts proyecta costos diarios', () => {
  const charts = buildDashboardCharts([{
    dayAr: '2026-10-15',
    twilioEstimatedUsd: 1,
    metaEstimatedUsd: 2,
    totalEstimatedUsd: 3,
    twilioConfirmedUsd: null,
    metaConfirmedUsd: null,
    totalConfirmedUsd: null,
    inbound: 4,
    outbound: 5,
    outboundBot: 3,
    outboundAgent: 2,
  }]);
  assert.equal(charts.dailyCosts[0].totalEstimatedUsd, 3);
  assert.equal(charts.dailyMessages[0].inbound, 4);
});
