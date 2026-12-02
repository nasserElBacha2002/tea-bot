import test from 'node:test';
import assert from 'node:assert/strict';
import { finishEventName, buildFinishedResult } from './sweep-batches.js';

test('finishEventName prioriza runtime fallido', () => {
  assert.equal(finishEventName(true, true), 'job_finished_with_runtime_cleanup_failed');
  assert.equal(finishEventName(false, true), 'job_finished_with_media_cleanup_pending');
  assert.equal(finishEventName(false, false), 'job_finished');
});

test('buildFinishedResult incluye mediaQueueUncertain', () => {
  const res = buildFinishedResult({
    runId: 'r1',
    cutoff: new Date('2026-01-01T00:00:00.000Z'),
    conversationsFound: 1,
    conversationsDeleted: 1,
    runtimeCleaned: 0,
    runtimeCleanupFailed: 0,
    runtimeCleanupSkipped: 0,
    deliveryStatusDeleted: 0,
    batchesProcessed: 1,
    pendingRuntimeSize: 0,
    pendingMediaCount: 0,
    mediaUncertain: false,
  }, 10, true, 'job_finished_with_media_cleanup_pending');
  assert.equal(res.mediaQueueUncertain, true);
  assert.equal(res.skipped, false);
});
