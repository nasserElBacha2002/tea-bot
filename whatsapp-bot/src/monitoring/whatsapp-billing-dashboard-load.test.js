import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveEffectiveWindow } from './whatsapp-billing-dashboard-load.js';

test('resolveEffectiveWindow usa effectiveWindow si viene', () => {
  const window = { startDayAr: '2026-01-01', endDayAr: '2026-01-07' };
  assert.equal(resolveEffectiveWindow({ effectiveWindow: window }), window);
});

test('resolveEffectiveWindow sin override es null', () => {
  assert.equal(resolveEffectiveWindow({}), null);
});
