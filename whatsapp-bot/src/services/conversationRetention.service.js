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
import {
  ackPendingStorageDelete,
  countPendingStorageDeletes,
  listPendingStorageDeletes,
} from '../repositories/retention-pending-storage.repository.js';
import { logRetention } from './conversation-retention/log.js';
import { runSweepAuthorized } from './conversation-retention/sweep.js';
import { PendingMediaDeletes } from './conversation-retention/pending-media.js';
import { RuntimeCleanup } from './conversation-retention/runtime-cleanup.js';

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
    this.runTransaction = deps.runTransaction || withTransaction;
    this.dbEnabled = deps.dbEnabled || isConversationDbEnabled;
    this.acquireLock = deps.acquireLock || tryAcquireSessionAppLock;
    this.releaseLock = deps.releaseLock || releaseSessionAppLock;
    this.verifyLock = deps.verifyLock || verifySessionAppLockHeld;
    this.timer = null;
    this.running = false;
    this.stopped = false;
    /** @type {Promise<unknown> | null} */
    this.activeSweep = null;
    this.runtimeCleanup = new RuntimeCleanup(deps.runtimeSession || sessionService, this.conversationRepo);
    this.pendingMedia = new PendingMediaDeletes({
      dbEnabled: this.dbEnabled,
      mediaService: deps.mediaService || inboundMediaService,
      listPendingStorageDeletes: deps.listPendingStorageDeletes || listPendingStorageDeletes,
      countPendingStorageDeletes: deps.countPendingStorageDeletes || countPendingStorageDeletes,
      ackPendingStorageDelete: deps.ackPendingStorageDelete || ackPendingStorageDelete,
    });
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
        // Let shutdown continue after waiting for the active sweep to settle.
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
}

const conversationRetentionService = new ConversationRetentionService();
export default conversationRetentionService;
