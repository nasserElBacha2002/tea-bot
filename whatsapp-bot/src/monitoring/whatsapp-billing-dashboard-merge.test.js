import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isReconciliationComparable,
  mergeDailyRows,
  overlayHistoricalDaily,
} from './whatsapp-billing-dashboard-merge.js';

test('mergeDailyRows combina estimado y provider', () => {
  const rows = mergeDailyRows(
    [{ dayAr: '2026-10-15', inbound: 1, whatsappOutbound: 2, outboundBot: 1, outboundAgent: 1 }],
    [{ dayAr: '2026-10-15', costs: { twilioEstimatedUsd: 0.1, metaEstimatedUsd: 0.2, totalEstimatedUsd: 0.3 } }],
    [{ usageStartDate: '2026-10-15', twilioUsd: 0.4, metaUsd: 0.5, whatsappSubtotalUsd: 0.9 }],
  );
  assert.equal(rows[0].twilioConfirmedUsd, 0.4);
  assert.equal(rows[0].twilioEstimatedUsd, 0.1);
});

test('overlayHistoricalDaily completa nulos con histórico', () => {
  const rows = overlayHistoricalDaily(
    [{ dayAr: '2026-10-15', twilioConfirmedUsd: null, metaConfirmedUsd: null, totalConfirmedUsd: null, twilioEstimatedUsd: 1, metaEstimatedUsd: 2, totalEstimatedUsd: 3, twilioQuality: 'est', metaQuality: 'est' }],
    [{ dayAr: '2026-10-15', twilioConfirmedUsd: 9, metaConfirmedUsd: 8, totalConfirmedUsd: 17, twilioEstimatedUsd: 1, metaEstimatedUsd: 2, totalEstimatedUsd: 3 }],
  );
  assert.equal(rows[0].twilioConfirmedUsd, 9);
  assert.equal(rows[0].persistedHistorical, true);
});

test('isReconciliationComparable exige ventana y moneda USD', () => {
  assert.equal(isReconciliationComparable({}, null, { startDayAr: 'a', endDayAr: 'b' }), false);
  assert.equal(isReconciliationComparable({}, {
    scope: 'whatsapp_subaccount',
    currency: 'USD',
    periodStart: 'a',
    periodEnd: 'b',
  }, { startDayAr: 'a', endDayAr: 'b' }), true);
});
