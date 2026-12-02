import test from 'node:test';
import assert from 'node:assert/strict';
import { logRetention } from './log.js';

test('logRetention no lanza sin job store', () => {
  logRetention('job_started', { runId: 'r1' });
  assert.ok(true);
});
