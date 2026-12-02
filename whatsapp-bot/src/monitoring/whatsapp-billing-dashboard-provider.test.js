import test from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../config.js';
import { resolveProviderLayer } from './whatsapp-billing-dashboard-provider.js';

test('resolveProviderLayer no llama Twilio si fetchUsage=false', async () => {
  const prev = config.monitoringTwilioEnabled;
  config.monitoringTwilioEnabled = true;
  const layer = await resolveProviderLayer({
    fetchUsage: false,
    usageWindow: { startDate: '2026-10-14', endDate: '2026-10-20' },
    usageCacheKey: 'test-key',
  });
  config.monitoringTwilioEnabled = prev;
  assert.equal(layer.externalFetch, false);
});
