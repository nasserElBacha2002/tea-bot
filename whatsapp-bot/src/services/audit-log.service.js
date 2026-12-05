import { isConversationDbEnabled, withTransaction } from '../db/index.js';
import auditLogRepository from '../repositories/audit-log.repository.js';

function serializeJson(value) {
  if (value == null) return null;
  return typeof value === 'string' ? value : JSON.stringify(value);
}

class AuditLogService {
  isEnabled() {
    return isConversationDbEnabled();
  }

  async record({
    actorUserId = null,
    entityType,
    entityId,
    action,
    beforeJson = null,
    afterJson = null,
    metadata = null,
  }) {
    if (!this.isEnabled()) return;
    try {
      const entry = {
        actorUserId,
        entityType,
        entityId,
        action,
        beforeJson: serializeJson(beforeJson),
        afterJson: serializeJson(afterJson),
        metadataJson: serializeJson({
          ...(metadata || {}),
          actor: metadata?.actor || (actorUserId ? 'user' : 'system_or_local_admin'),
        }),
      };
      if (metadata?.providerMessageId) {
        await withTransaction(async (transaction) => {
          const existingId = await auditLogRepository.findIdByProviderMessageId(
            entityType,
            entityId,
            action,
            metadata.providerMessageId,
            { transaction },
          );
          if (existingId) return;
          await auditLogRepository.insert(entry, { transaction });
        });
        return;
      }
      await auditLogRepository.insert(entry);
    } catch (err) {
      // Best-effort audit recording must not cause the caller to repeat its primary operation.
      console.warn(`[AuditLog] No se pudo registrar ${action}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

const auditLogService = new AuditLogService();
export default auditLogService;
