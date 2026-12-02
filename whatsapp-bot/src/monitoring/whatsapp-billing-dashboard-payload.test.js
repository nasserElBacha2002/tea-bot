import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFreeTierMonth } from './whatsapp-billing-dashboard-payload.js';

test('buildFreeTierMonth calcula remaining', () => {
  const month = buildFreeTierMonth(
    { finalFreeTierUsed: 100 },
    true,
    { count: 10, quality: 'confirmed' },
  );
  assert.equal(month.allowance, 1000);
  assert.equal(month.remaining, 900);
});
