import { isStorageKeyEligibleForDelete } from '../../repositories/retention-pending-storage.repository.js';

export class PendingMediaDeletes {
  constructor({ dbEnabled, mediaService, listPendingStorageDeletes, countPendingStorageDeletes, ackPendingStorageDelete }) {
    this.dbEnabled = dbEnabled;
    this.mediaService = mediaService;
    this.listPendingStorageDeletes = listPendingStorageDeletes;
    this.countPendingStorageDeletes = countPendingStorageDeletes;
    this.ackPendingStorageDelete = ackPendingStorageDelete;
    /** @type {Set<string>} */
    this.keys = new Set();
  }

  enqueue(keys) {
    for (const key of keys) this.keys.add(key);
  }

  async count() {
    const memory = this.keys.size;
    if (!this.dbEnabled()) return { count: memory, uncertain: false };
    try {
      const durable = await this.countPendingStorageDeletes();
      return { count: Math.max(memory, durable), uncertain: false };
    } catch (error) {
      console.error(`[ConversationRetention] pending media count failed: ${error.message}`);
      return { count: memory, uncertain: true };
    }
  }

  async hydrate() {
    if (!this.dbEnabled()) return;
    try {
      const keys = await this.listPendingStorageDeletes({ limit: 2000 });
      for (const key of keys) {
        if (isStorageKeyEligibleForDelete(key)) {
          this.keys.add(key);
        }
      }
    } catch (error) {
      console.error(`[ConversationRetention] pending media hydrate failed: ${error.message}`);
      throw error;
    }
  }

  async flush() {
    let deleted = 0;
    let failed = 0;
    for (const key of [...this.keys]) {
      if (!isStorageKeyEligibleForDelete(key)) {
        this.keys.delete(key);
        continue;
      }
      const result = await this.mediaService.deleteStoredObjects([key]);
      if (result.deleted > 0 || result.failed === 0) {
        this.keys.delete(key);
        try {
          await this.ackPendingStorageDelete(key);
        } catch (ackError) {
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
}
