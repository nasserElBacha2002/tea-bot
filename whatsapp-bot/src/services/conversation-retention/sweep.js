import { randomUUID } from 'node:crypto';
import { config } from '../../config.js';
import {
  RETENTION_SWEEP_LOCK_RESOURCE,
} from '../../db/session-app-lock.js';
import { computeRetentionCutoff } from '../../utils/conversation-retention.js';
import { isShuttingDown } from '../../process/shutdown-coordinator.js';
import { logRetention } from './log.js';
import {
  processSweepBatches,
  buildInterruptedResult,
  finishEventName,
  buildFinishedResult,
} from './sweep-batches.js';

const DISTRIBUTED_LOCK_TIMEOUT_MS = 0;

function emptyCounters(runId, cutoff, batchSize) {
  return {
    runId,
    cutoff,
    batchSize,
    conversationsFound: 0,
    conversationsDeleted: 0,
    runtimeCleaned: 0,
    runtimeCleanupFailed: 0,
    runtimeCleanupSkipped: 0,
    mediaCleanupFailed: 0,
    deliveryStatusDeleted: 0,
    batchesProcessed: 0,
    lockHeld: false,
  };
}

async function hydrateAndRetryPending(service, counters) {
  await service._hydratePendingMediaFromStore();
  const pendingRetry = await service._retryPendingRuntimeCleanup();
  counters.runtimeCleaned += pendingRetry.cleaned;
  counters.runtimeCleanupFailed += pendingRetry.failed;
  counters.runtimeCleanupSkipped += pendingRetry.skipped;
  const mediaRetry = await service._retryPendingMediaDeletes();
  counters.mediaCleanupFailed += mediaRetry.failed;
}

export async function runSweepAuthorized(service, { now = new Date() } = {}) {
  const runId = randomUUID();
  const startedAt = Date.now();
  const cutoff = computeRetentionCutoff(now, config.conversationRetentionDays);
  const counters = emptyCounters(runId, cutoff, config.conversationRetentionBatchSize);

  try {
    const lock = await service.acquireLock(RETENTION_SWEEP_LOCK_RESOURCE, DISTRIBUTED_LOCK_TIMEOUT_MS);
    if (!lock.acquired) {
      logRetention('job_skipped_distributed_lock', {
        runId,
        returnCode: lock.returnCode ?? null,
      });
      return {
        skipped: true,
        skipReason: 'distributed_lock',
        cutoff,
        conversationsFound: 0,
        conversationsDeleted: 0,
        runtimeCleaned: 0,
        runtimeCleanupFailed: 0,
        durationMs: Date.now() - startedAt,
      };
    }
    counters.lockHeld = true;

    logRetention('job_started', {
      runId,
      cutoff: cutoff.toISOString(),
      retentionDays: config.conversationRetentionDays,
      batchSize: counters.batchSize,
    });

    await hydrateAndRetryPending(service, counters);
    await processSweepBatches(service, counters);

    const interruptedByShutdown = isShuttingDown() || service.stopped;
    const durationMs = Date.now() - startedAt;
    const pendingMediaStats = await service._pendingMediaCount();
    counters.pendingRuntimeSize = service.pendingRuntimeCleanup.size;
    counters.pendingMediaCount = pendingMediaStats.count;
    counters.mediaUncertain = pendingMediaStats.uncertain;

    if (interruptedByShutdown) {
      return buildInterruptedResult(counters, durationMs);
    }

    const partialRuntime = counters.runtimeCleanupFailed > 0 || service.pendingRuntimeCleanup.size > 0;
    const partialMedia = pendingMediaStats.count > 0
      || counters.mediaCleanupFailed > 0
      || pendingMediaStats.uncertain
      || service.mediaQueueState.hydrateFailed
      || service.mediaQueueState.ackFailed > 0;
    return buildFinishedResult(counters, durationMs, partialMedia, finishEventName(partialRuntime, partialMedia));
  } catch (error) {
    const durationMs = Date.now() - startedAt;
    logRetention('error', {
      runId,
      cutoff: cutoff.toISOString(),
      conversations_found: counters.conversationsFound,
      conversations_deleted: counters.conversationsDeleted,
      runtime_cleaned: counters.runtimeCleaned,
      runtime_cleanup_failed: counters.runtimeCleanupFailed,
      duration: durationMs,
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  } finally {
    if (counters.lockHeld) {
      try {
        await service.releaseLock(RETENTION_SWEEP_LOCK_RESOURCE);
      } catch (releaseError) {
        console.error(
          `[ConversationRetention] lock release failed: ${releaseError instanceof Error ? releaseError.message : String(releaseError)}`,
        );
      }
    }
  }
}
