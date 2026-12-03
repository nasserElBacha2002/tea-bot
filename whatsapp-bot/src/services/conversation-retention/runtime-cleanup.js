import { CHANNEL_WHATSAPP } from '../../constants/conversation-channels.js';
import { logRetention } from './log.js';

export class RuntimeCleanup {
  constructor(runtimeSession, conversationRepo) {
    this.runtimeSession = runtimeSession;
    this.conversationRepo = conversationRepo;
    /** @type {Map<string, { conversationId: string, externalUserId: string, channel: string }>} */
    this.pending = new Map();
  }

  get pendingCount() {
    return this.pending.size;
  }

  keyFor(row) {
    return String(row?.conversationId || row?.id || '');
  }

  async retry() {
    const pending = [...this.pending.values()];
    return this.cleanup(pending);
  }

  async cleanup(rows) {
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
          this.pending.delete(this.keyFor(row));
          logRetention('runtime_cleanup_skipped', {
            conversationId,
            reason: result.action,
          });
          continue;
        }
        if (result.action === 'no_session') {
          this.pending.delete(this.keyFor(row));
          continue;
        }
        this.pending.delete(this.keyFor(row));
        cleaned += 1;
        logRetention('runtime_cleaned', { conversationId: row.id || conversationId });
      } catch (error) {
        failed += 1;
        this.pending.set(this.keyFor(row), {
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
}
