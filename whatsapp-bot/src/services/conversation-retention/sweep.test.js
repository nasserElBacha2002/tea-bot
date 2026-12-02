import test from 'node:test';
import assert from 'node:assert/strict';
import { runSweepAuthorized } from './sweep.js';

test('runSweepAuthorized salta si no adquiere lock', async () => {
  const service = {
    acquireLock: async () => ({ acquired: false, returnCode: -1 }),
    releaseLock: async () => {},
  };
  const res = await runSweepAuthorized(service, { now: new Date('2026-01-15T00:00:00.000Z') });
  assert.equal(res.skipped, true);
  assert.equal(res.skipReason, 'distributed_lock');
});
