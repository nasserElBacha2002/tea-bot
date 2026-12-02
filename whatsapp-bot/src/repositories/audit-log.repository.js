/** @typedef {import('../types/persistence-options.js').TransactionOptions} TransactionOptions */
import { query, isConversationDbEnabled } from '../db/index.js';

/** Valores persistidos en `audit_logs.action` (alineados a TRANSITION_TYPES). */
const ATTENTION_ACTIONS = Object.freeze([
  'bot_handoff',
  'manual_takeover',
  'manual_reassign',
  'legacy_assign',
  'return_to_bot',
  'reopen',
  'reentry',
  'legacy_state_normalized',
]);
const RETURN_TO_BOT_ACTION = 'return_to_bot';

function mapAttentionRow(row) {
  if (!row) return null;
  let metadata = {};
  try {
    metadata = row.metadata_json ? JSON.parse(row.metadata_json) : {};
  } catch {
    metadata = {};
  }
  let after = {};
  try {
    after = row.after_json ? JSON.parse(row.after_json) : {};
  } catch {
    after = {};
  }
  let before = {};
  try {
    before = row.before_json ? JSON.parse(row.before_json) : {};
  } catch {
    before = {};
  }
  let outcome = metadata.outcome ?? after.outcome ?? null;
  if (!outcome && metadata.origin === row.action && after.status != null) {
    outcome = 'confirmed';
  }
  return {
    id: row.id,
    transitionType: row.action,
    createdAt: row.created_at,
    previousStatus: before.status ?? metadata.previousStatus ?? null,
    newStatus: after.status ?? metadata.newStatus ?? null,
    outcome,
    reasonCode: metadata.reasonCode ?? after.reasonCode ?? null,
    actorKind: metadata.actorKind ?? null,
    actorAgentId: metadata.actorAgentId ?? null,
    correlationId: metadata.correlationId ?? null,
    reentryArmed: after.reentryArmed ?? metadata.reentryArmed ?? null,
    resolvedHandoffCount: metadata.resolvedHandoffCount ?? null,
  };
}

class AuditLogRepository {
  isEnabled() {
    return isConversationDbEnabled();
  }

  async findIdByProviderMessageId(entityType, entityId, action, providerMessageId, options = {}) {

    const { transaction } = options;
    const { rows } = await query(
      `SELECT TOP (1) id
       FROM dbo.audit_logs WITH (UPDLOCK, HOLDLOCK)
       WHERE entity_type = $1
         AND entity_id = $2
         AND action = $3
         AND ISJSON(metadata_json) = 1
         AND JSON_VALUE(metadata_json, '$.providerMessageId') = $4`,
      [entityType, String(entityId), action, String(providerMessageId)],
      { transaction },
    );
    return rows[0]?.id ?? null;
  }

  async insert(entry, options = {}) {

    const { transaction } = options;
    await query(
      `INSERT INTO dbo.audit_logs (
        actor_user_id, entity_type, entity_id, action,
        before_json, after_json, metadata_json
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        entry.actorUserId ?? null,
        entry.entityType,
        String(entry.entityId),
        entry.action,
        entry.beforeJson,
        entry.afterJson,
        entry.metadataJson,
      ],
      { transaction },
    );
  }

  async listConversationAttentionTransitions(conversationId, { limit = 50, offset = 0 } = {}) {
    if (!this.isEnabled() || !conversationId) return [];
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
    const safeOffset = Math.max(Number(offset) || 0, 0);
    const actions = [...ATTENTION_ACTIONS];
    const placeholders = actions.map((_, idx) => `$${idx + 2}`).join(', ');
    const { rows } = await query(
      `SELECT id, action, before_json, after_json, metadata_json, created_at
       FROM dbo.audit_logs
       WHERE entity_type = N'conversation'
         AND entity_id = $1
         AND action IN (${placeholders})
       ORDER BY created_at DESC
       OFFSET $${actions.length + 2} ROWS FETCH NEXT $${actions.length + 3} ROWS ONLY`,
      [String(conversationId), ...actions, safeOffset, safeLimit],
    );
    return dedupeAttentionHistoryRows(rows.map(mapAttentionRow));
  }

  async countReturnToBotInPeriod(startUtc, endUtcExclusive) {
    if (!this.isEnabled()) return 0;
    const { rows } = await query(
      `SELECT COUNT(*) AS total
       FROM dbo.audit_logs
       WHERE entity_type = N'conversation'
         AND action = $1
         AND created_at >= $2
         AND created_at < $3
         AND ISJSON(metadata_json) = 1
         AND JSON_VALUE(metadata_json, '$.outcome') = N'confirmed'`,
      [RETURN_TO_BOT_ACTION, startUtc, endUtcExclusive],
    );
    return Number(rows[0]?.total ?? 0);
  }

  async findAttentionAuditByCorrelation(conversationId, transitionType, correlationId) {
    if (!conversationId || !transitionType || !correlationId) return null;
    const { rows } = await query(
      `SELECT TOP (1) id
       FROM dbo.audit_logs
       WHERE entity_type = N'conversation'
         AND entity_id = $1
         AND action = $2
         AND ISJSON(metadata_json) = 1
         AND JSON_VALUE(metadata_json, '$.correlationId') = $3`,
      [String(conversationId), transitionType, String(correlationId)],
    );
    return rows[0]?.id ?? null;
  }
}

function dedupeAttentionHistoryRows(rows) {
  if (!rows?.length) return [];
  const byKey = new Map();
  for (const row of rows) {
    const key = row.correlationId
      ? `${row.transitionType}:${row.correlationId}`
      : row.id;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, row);
      continue;
    }
    const prefer = pickPreferredAttentionRow(existing, row);
    byKey.set(key, prefer);
  }
  return [...byKey.values()].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

function pickPreferredAttentionRow(a, b) {
  const aScore = attentionRowRichness(a);
  const bScore = attentionRowRichness(b);
  if (bScore !== aScore) return bScore > aScore ? b : a;
  return new Date(b.createdAt).getTime() >= new Date(a.createdAt).getTime() ? b : a;
}

function attentionRowRichness(row) {
  let score = 0;
  if (row.outcome) score += 2;
  if (row.reasonCode) score += 1;
  if (row.actorAgentId) score += 1;
  return score;
}

const auditLogRepository = new AuditLogRepository();
export default auditLogRepository;