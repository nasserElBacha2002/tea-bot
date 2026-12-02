import { isShuttingDown } from '../../process/shutdown-coordinator.js';
import { RETENTION_SWEEP_LOCK_RESOURCE } from '../../db/session-app-lock.js';
import { logRetention } from './log.js';

export async function processSweepBatches(service, counters) {
  while (!isShuttingDown() && !service.stopped) {
    const deleted = await service.runTransaction(async (transaction) =>
      service.conversationRepo.deleteInactiveRetentionBatch(counters.cutoff, {
        limit: counters.batchSize,
        transaction,
        attachmentRepo: service.attachmentRepo,
      }),
    );
    counters.batchesProcessed += 1;
    const removed = deleted.rows || [];
    counters.deliveryStatusDeleted += Number(deleted.deliveryStatusDeleted || 0);
    if (removed.length === 0) break;
    for (const key of deleted.storageKeys || []) {
      service.pendingMediaDeletes.add(key);
    }

    counters.conversationsFound += removed.length;
    counters.conversationsDeleted += removed.length;
    for (const row of removed) {
      logRetention('sql_deleted', { runId: counters.runId, conversationId: row.id });
    }

    if (counters.lockHeld && !(await service.verifyLock(RETENTION_SWEEP_LOCK_RESOURCE))) {
      throw new Error('distributed_lock_lost');
    }
    const mediaFlush = await service._flushPendingMediaDeletes();
    counters.mediaCleanupFailed += mediaFlush.failed;
    const cleanup = await service._cleanupRuntimeSessions(removed);
    counters.runtimeCleaned += cleanup.cleaned;
    counters.runtimeCleanupFailed += cleanup.failed;
    counters.runtimeCleanupSkipped += cleanup.skipped;
  }
}

export function buildInterruptedResult(counters, durationMs) {
  logRetention('job_stopped_shutdown', {
    runId: counters.runId,
    conversations_deleted: counters.conversationsDeleted,
    batches_processed: counters.batchesProcessed,
    runtime_cleaned: counters.runtimeCleaned,
    runtime_cleanup_failed: counters.runtimeCleanupFailed,
    pending_runtime_cleanup: counters.pendingRuntimeSize,
    pending_media_deletes: counters.pendingMediaCount,
    duration: durationMs,
  });
  return {
    skipped: false,
    interrupted: true,
    runId: counters.runId,
    cutoff: counters.cutoff,
    conversationsFound: counters.conversationsFound,
    conversationsDeleted: counters.conversationsDeleted,
    runtimeCleaned: counters.runtimeCleaned,
    runtimeCleanupFailed: counters.runtimeCleanupFailed,
    runtimeCleanupSkipped: counters.runtimeCleanupSkipped,
    durationMs,
  };
}

export function finishEventName(partialRuntime, partialMedia) {
  if (partialRuntime) return 'job_finished_with_runtime_cleanup_failed';
  if (partialMedia) return 'job_finished_with_media_cleanup_pending';
  return 'job_finished';
}

export function buildFinishedResult(counters, durationMs, partialMedia, finishEvent) {
  logRetention(finishEvent, {
    runId: counters.runId,
    cutoff: counters.cutoff.toISOString(),
    conversations_found: counters.conversationsFound,
    conversations_deleted: counters.conversationsDeleted,
    delivery_status_deleted: counters.deliveryStatusDeleted,
    batches_processed: counters.batchesProcessed,
    runtime_cleaned: counters.runtimeCleaned,
    runtime_cleanup_skipped: counters.runtimeCleanupSkipped,
    runtime_cleanup_failed: counters.runtimeCleanupFailed,
    pending_runtime_cleanup: counters.pendingRuntimeSize,
    pending_media_deletes: counters.pendingMediaCount,
    media_queue_uncertain: counters.mediaUncertain,
    duration: durationMs,
  });
  return {
    skipped: false,
    runId: counters.runId,
    cutoff: counters.cutoff,
    conversationsFound: counters.conversationsFound,
    conversationsDeleted: counters.conversationsDeleted,
    runtimeCleaned: counters.runtimeCleaned,
    runtimeCleanupFailed: counters.runtimeCleanupFailed,
    runtimeCleanupSkipped: counters.runtimeCleanupSkipped,
    mediaQueueUncertain: partialMedia,
    durationMs,
  };
}
