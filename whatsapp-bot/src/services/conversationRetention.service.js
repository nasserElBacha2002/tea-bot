import { config } from '../config.js';
import { isConversationDbEnabled, withTransaction } from '../db/index.js';
import {
  releaseSessionAppLock,
  tryAcquireSessionAppLock,
  verifySessionAppLockHeld,
} from '../db/session-app-lock.js';
import conversationRepository from '../repositories/conversation.repository.js';
import sessionService from './session.service.js';
import attachmentRepository from '../repositories/conversation-message-attachment.repository.js';
import inboundMediaService from './inbound-media.service.js';
import { isShuttingDown } from '../process/shutdown-coordinator.js';
import { CHANNEL_WHATSAPP } from '../constants/conversation-channels.js';
import {
  ackPendingStorageDelete,
  countPendingStorageDeletes,
  isStorageKeyEligibleForDelete,
  listPendingStorageDeletes,
} from '../repositories/retention-pending-storage.repository.js';
import { logRetention } from './conversation-retention/log.js';
import { runSweepAuthorized } from './conversation-retention/sweep.js';

/**
 * Job diario: elimina conversaciones inactivas respecto del cutoff.
 * Limpieza runtime condicionada a conversationId; lock distribuido vía sp_getapplock.
 */
export class ConversationRetentionService {
  /**
   * @param {{
   *   conversationRepo?: typeof conversationRepository,
   *   attachmentRepo?: typeof attachmentRepository,
   *   mediaService?: typeof inboundMediaService,
   *   runtimeSession?: typeof sessionService,
   *   runTransaction?: typeof withTransaction,
   *   dbEnabled?: () => boolean,
   *   acquireLock?: typeof tryAcquireSessionAppLock,
   *   releaseLock?: typeof releaseSessionAppLock,
   *   verifyLock?: (resource: string) => Promise<boolean>,
   *   listPendingStorageDeletes?: typeof listPendingStorageDeletes,
   *   countPendingStorageDeletes?: typeof countPendingStorageDeletes,
   *   ackPendingStorageDelete?: typeof ackPendingStorageDelete,
   * }} [deps]
   */
  constructor(deps = {}) {
    this.conversationRepo = deps.conversationRepo || conversationRepository;
    this.attachmentRepo = deps.attachmentRepo || attachmentRepository;
    this.mediaService = deps.mediaService || inboundMediaService;
    this.runtimeSession = deps.runtimeSession || sessionService;
    this.runTransaction = deps.runTransaction || withTransaction;
    this.dbEnabled = deps.dbEnabled || isConversationDbEnabled;
    this.acquireLock = deps.acquireLock || tryAcquireSessionAppLock;
    this.releaseLock = deps.releaseLock || releaseSessionAppLock;
    this.verifyLock = deps.verifyLock || verifySessionAppLockHeld;
    this.listPendingStorageDeletes = deps.listPendingStorageDeletes || listPendingStorageDeletes;
    this.countPendingStorageDeletes = deps.countPendingStorageDeletes || countPendingStorageDeletes;
    this.ackPendingStorageDelete = deps.ackPendingStorageDelete || ackPendingStorageDelete;
    this.timer = null;
    this.running = false;
    this.stopped = false;
    /** @type {Promise<unknown> | null} */
    this.activeSweep = null;
  /** @type {Map<string, { conversationId: string, externalUserId: string, channel: string }>} */
    this.pendingRuntimeCleanup = new Map();
    /** @type {Set<string>} */
    this.pendingMediaDeletes = new Set();
    this.mediaQueueState = {
      hydrateFailed: false,
      countUncertain: false,
      ackFailed: 0,
    };
  }

  isEnabled() {
    return Boolean(config.conversationRetentionEnabled) && this.dbEnabled();
  }

  start() {
    if (!this.isEnabled()) return;
    if (this.timer) return;
    this.stopped = false;
    const intervalMs = Number(config.conversationRetentionIntervalHours) * 60 * 60 * 1000;
    void this.runScheduledSweep();
    this.timer = setInterval(() => {
      void this.runScheduledSweep();
    }, intervalMs);
    if (typeof this.timer.unref === 'function') this.timer.unref();
    console.log(
      `[ConversationRetention] enabled days=${config.conversationRetentionDays} intervalHours=${config.conversationRetentionIntervalHours} batchSize=${config.conversationRetentionBatchSize}`,
    );
  }

  async stop() {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.activeSweep) {
      await this.activeSweep.catch((error) => {
        console.warn(`[ConversationRetention] sweep rejected during stop: ${error?.message || error}`);
      });
    }
  }

  async runScheduledSweep(options = {}) {
    try {
      return await this.runSweep(options);
    } catch (error) {
      logRetention('error', {
        error: error instanceof Error ? error.message : String(error),
      });
      return {
        skipped: false,
        failed: true,
        cutoff: null,
        conversationsFound: 0,
        conversationsDeleted: 0,
        runtimeCleaned: 0,
        runtimeCleanupFailed: 0,
        durationMs: 0,
      };
    }
  }

  async runSweep({ now = new Date() } = {}) {
    if (!this.isEnabled() || this.stopped || isShuttingDown()) {
      return {
        skipped: true,
        cutoff: null,
        conversationsFound: 0,
        conversationsDeleted: 0,
        runtimeCleaned: 0,
        runtimeCleanupFailed: 0,
        durationMs: 0,
      };
    }
    if (this.running) {
      logRetention('job_skipped_already_running');
      return {
        skipped: true,
        skipReason: 'local_overlap',
        cutoff: null,
        conversationsFound: 0,
        conversationsDeleted: 0,
        runtimeCleaned: 0,
        runtimeCleanupFailed: 0,
        durationMs: 0,
      };
    }

    this.running = true;
    const sweep = this._runSweepAuthorized({ now });
    this.activeSweep = sweep;
    try {
      return await sweep;
    } finally {
      this.activeSweep = null;
      this.running = false;
    }
  }

  async _runSweepAuthorized({ now = new Date() } = {}) {
    return runSweepAuthorized(this, { now });
  }

  async _pendingMediaCount() {
    const memory = this.pendingMediaDeletes.size;
    if (!this.dbEnabled()) return { count: memory, uncertain: false };
    try {
      const durable = await this.countPendingStorageDeletes();
      return { count: Math.max(memory, durable), uncertain: false };
    } catch (error) {
      this.mediaQueueState.countUncertain = true;
      console.error(`[ConversationRetention] pending media count failed: ${error.message}`);
      return { count: memory, uncertain: true };
    }
  }

  async _hydratePendingMediaFromStore() {
    if (!this.dbEnabled()) return;
    try {
      const keys = await this.listPendingStorageDeletes({ limit: 2000 });
      for (const key of keys) {
        if (isStorageKeyEligibleForDelete(key)) {
          this.pendingMediaDeletes.add(key);
        }
      }
    } catch (error) {
      this.mediaQueueState.hydrateFailed = true;
      console.error(`[ConversationRetention] pending media hydrate failed: ${error.message}`);
      throw error;
    }
  }

  _pendingRuntimeKey(row) {
    return String(row?.conversationId || row?.id || '');
  }

  async _retryPendingRuntimeCleanup() {
    const pending = [...this.pendingRuntimeCleanup.values()];
    return this._cleanupRuntimeSessions(pending);
  }

  async _cleanupRuntimeSessions(rows) {
    let cleaned = 0;
    let failed = 0;
    let skipped = 0;
    for (const row of rows) {
      if (!row?.externalUserId) continue;
      const conversationId = row.conversationId || row.id;
      const channel = row.channel || CHANNEL_WHATSAPP;
      try {
        const result = await this.runtimeSession.resetSessionForDeletedConversation(
          row.externalUserId,
          conversationId,
          {
            resolveActiveConversation: () => this.conversationRepo.findByChannelAndExternalUserId(
              channel,
              row.externalUserId,
            ),
          },
        );
        if (
          result.action === 'skipped_bound_to_other_conversation'
          || result.action === 'skipped_new_conversation'
          || result.action === 'skipped_concurrent_mutation'
        ) {
          skipped += 1;
          this.pendingRuntimeCleanup.delete(this._pendingRuntimeKey(row));
          logRetention('runtime_cleanup_skipped', {
            conversationId,
            reason: result.action,
          });
          continue;
        }
        if (result.action === 'no_session') {
          this.pendingRuntimeCleanup.delete(this._pendingRuntimeKey(row));
          continue;
        }
        this.pendingRuntimeCleanup.delete(this._pendingRuntimeKey(row));
        cleaned += 1;
        logRetention('runtime_cleaned', { conversationId: row.id || conversationId });
      } catch (error) {
        failed += 1;
        this.pendingRuntimeCleanup.set(this._pendingRuntimeKey(row), {
          conversationId,
          externalUserId: row.externalUserId,
          channel,
        });
        logRetention('runtime_cleanup_failed', {
          conversationId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return { cleaned, failed, skipped };
  }

  async _flushPendingMediaDeletes() {
    let deleted = 0;
    let failed = 0;
    for (const key of [...this.pendingMediaDeletes]) {
      if (!isStorageKeyEligibleForDelete(key)) {
        this.pendingMediaDeletes.delete(key);
        continue;
      }
      const result = await this.mediaService.deleteStoredObjects([key]);
      if (result.deleted > 0 || result.failed === 0) {
        this.pendingMediaDeletes.delete(key);
        try {
          await this.ackPendingStorageDelete(key);
        } catch (ackError) {
          this.mediaQueueState.ackFailed += 1;
          failed += 1;
          console.error(`[ConversationRetention] pending media ack failed: ${ackError.message}`);
        }
        if (result.deleted > 0) deleted += 1;
      } else if (result.failed > 0) {
        failed += 1;
      }
    }
    return { deleted, failed };
  }

  async _retryPendingMediaDeletes() {
    return this._flushPendingMediaDeletes();
  }
}

const conversationRetentionService = new ConversationRetentionService();
export default conversationRetentionService;