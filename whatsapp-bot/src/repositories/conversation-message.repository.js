/** @typedef {import('../types/persistence-options.js').TransactionOptions} TransactionOptions */
import { query, parseJsonColumn } from '../db/index.js';
import { withFencedWrite } from '../monitoring/inbound-lease.js';
import {
  RETURN_TO_BOT_BODY,
  RETURN_TO_BOT_EVENT,
} from '../utils/conversation-reentry-policy.js';

export function mapMessageRecord(row) {
  if (!row) return null;
  return mapRow(row);
}

function mapRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    conversationId: row.conversation_id,
    direction: row.direction,
    senderType: row.sender_type,
    body: row.body,
    provider: row.provider,
    providerMessageId: row.provider_message_id,
    rawPayloadJson: parseJsonColumn(row.raw_payload_json, null),
    metadataJson: parseJsonColumn(row.metadata_json, null),
    createdAt: row.created_at,
  };
}

function serializeJson(value) {
  if (value == null) return null;
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function isUniqueViolation(error) {
  const number = error?.number || error?.originalError?.info?.number;
  return number === 2627 || number === 2601;
}

class ConversationMessageRepository {
  async createMessage(data, options = {}) {
    const { transaction } = options;
    return withFencedWrite(transaction, (tx) => this.insertMessage(data, tx));
  }

  async insertMessage(data, transaction) {
    const {
      conversationId,
      direction,
      senderType,
      body = '',
      provider,
      providerMessageId = null,
      rawPayloadJson = null,
      metadataJson = null,
    } = data;

    if (providerMessageId) {
      const existing = await this.findByProviderMessageId(provider, providerMessageId, { transaction });
      if (existing) return existing;
    }

    try {
      const { rows } = await query(
        `INSERT INTO dbo.conversation_messages (
          conversation_id, direction, sender_type, body, provider,
          provider_message_id, raw_payload_json, metadata_json
        )
        OUTPUT INSERTED.*
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          conversationId,
          direction,
          senderType,
          body,
          provider,
          providerMessageId,
          serializeJson(rawPayloadJson),
          serializeJson(metadataJson),
        ],
        { transaction },
      );
      return mapRow(rows[0]);
    } catch (error) {
      if (!isUniqueViolation(error) || !providerMessageId) throw error;
      const existing = await this.findByProviderMessageId(provider, providerMessageId, { transaction });
      if (existing) return existing;
      throw error;
    }
  }

  async recordTurnEffect(provider, providerMessageId, effect, options = {}) {

    const { transaction } = options;
    return withFencedWrite(transaction, async (tx) => {
      const existing = await this.findByProviderMessageId(provider, providerMessageId, { transaction: tx });
      if (!existing) return null;
      if (existing.metadataJson?.turnEffect?.messageId === effect.messageId) return existing;
      const metadata = { ...(existing.metadataJson || {}), turnEffect: effect };
      await query(
        `UPDATE dbo.conversation_messages
         SET metadata_json = $1
         WHERE id = $2`,
        [JSON.stringify(metadata), existing.id],
        { transaction: tx },
      );
      return { ...existing, metadataJson: metadata };
    });
  }

  async findLatestSystemEvent(conversationId, eventName, options = {}) {

    const { transaction } = options;
    const { rows } = await query(
      `SELECT TOP (1) * FROM dbo.conversation_messages
       WHERE conversation_id = $1
         AND sender_type = N'system'
         AND JSON_VALUE(metadata_json, '$.event') = $2
       ORDER BY created_at DESC`,
      [conversationId, eventName],
      { transaction },
    );
    return mapRow(rows[0]);
  }

  async findByProviderMessageId(provider, providerMessageId, options = {}) {

    const { transaction } = options;
    const { rows } = await query(
      `SELECT TOP (1) * FROM dbo.conversation_messages
       WHERE provider = $1 AND provider_message_id = $2`,
      [provider, providerMessageId],
      { transaction },
    );
    return mapRow(rows[0]);
  }

  async findById(messageId, options = {}) {

    const { transaction } = options;
    const { rows } = await query(
      `SELECT TOP (1) * FROM dbo.conversation_messages WHERE id = $1`,
      [messageId],
      { transaction },
    );
    return mapRow(rows[0]);
  }

  async findByClientRequestId(conversationId, clientRequestId, options = {}) {

    const { transaction } = options;
    const { rows } = await query(
      `SELECT TOP (1) *
       FROM dbo.conversation_messages
       WHERE conversation_id = $1
         AND ISJSON(metadata_json) = 1
         AND JSON_VALUE(metadata_json, '$.clientRequestId') = $2
       ORDER BY created_at DESC`,
      [conversationId, clientRequestId],
      { transaction },
    );
    return mapRow(rows[0]);
  }

  async expireStaleOutboundDispatchLeases(messageId) {
    await query(
      `UPDATE dbo.conversation_messages
       SET metadata_json = JSON_MODIFY(
         JSON_MODIFY(
           JSON_MODIFY(
             JSON_MODIFY(metadata_json, '$.outboundDelivery.state', 'uncertain'),
             '$.outboundDelivery.dispatching', 'false'
           ),
           '$.outboundDelivery.error', 'dispatch_lease_expired'
         ),
         '$.outboundDelivery.dispatchLeaseUntil', NULL
       )
       WHERE id = $1
         AND ISJSON(metadata_json) = 1
         AND JSON_VALUE(metadata_json, '$.outboundDelivery.state') = 'pending'
         AND JSON_VALUE(metadata_json, '$.outboundDelivery.dispatching') = 'true'
         AND TRY_CONVERT(datetime2, JSON_VALUE(metadata_json, '$.outboundDelivery.dispatchLeaseUntil')) < SYSUTCDATETIME()`,
      [messageId],
    );
  }

  async tryAcquireOutboundDispatchLease(messageId, workerId, leaseUntil) {
    const { rows } = await query(
      `DECLARE @updated TABLE (id UNIQUEIDENTIFIER);
       UPDATE dbo.conversation_messages
       SET metadata_json = JSON_MODIFY(
         JSON_MODIFY(
           JSON_MODIFY(
             JSON_MODIFY(
               JSON_MODIFY(metadata_json, '$.outboundDelivery.dispatching', 'true'),
               '$.outboundDelivery.dispatchWorkerId', $2
             ),
             '$.outboundDelivery.dispatchLeaseUntil', $3
           ),
           '$.outboundDelivery.dispatchAttempts',
           COALESCE(TRY_CONVERT(int, JSON_VALUE(metadata_json, '$.outboundDelivery.dispatchAttempts')), 0) + 1
         ),
         '$.outboundDelivery.state',
         CASE
           WHEN JSON_VALUE(metadata_json, '$.outboundDelivery.state') = 'failed' THEN 'pending'
           ELSE JSON_VALUE(metadata_json, '$.outboundDelivery.state')
         END
       )
       OUTPUT INSERTED.id INTO @updated
       WHERE id = $1
         AND ISJSON(metadata_json) = 1
         AND JSON_VALUE(metadata_json, '$.outboundDelivery.state') IN (N'pending', N'failed')
         AND COALESCE(JSON_VALUE(metadata_json, '$.outboundDelivery.dispatching'), N'false') = N'false';
       SELECT id FROM @updated;`,
      [messageId, workerId, leaseUntil],
    );
    return Boolean(rows[0]?.id);
  }

  async updateProviderMessageAndMetadata(messageId, providerMessageId, metadataJson) {
    await query(
      `UPDATE dbo.conversation_messages
       SET provider_message_id = COALESCE($2, provider_message_id),
           metadata_json = $3
       WHERE id = $1`,
      [messageId, providerMessageId, serializeJson(metadataJson)],
    );
  }

  async listByConversationId(conversationId, options = {}) {
    const limit = Math.min(Math.max(Number(options.limit) || 100, 1), 500);
    const offset = Math.max(Number(options.offset) || 0, 0);
    const order = String(options.order || 'asc').toLowerCase() === 'desc' ? 'DESC' : 'ASC';

    const { rows } = await query(
      `SELECT * FROM dbo.conversation_messages
       WHERE conversation_id = $1
       ORDER BY created_at ${order}
       OFFSET $3 ROWS FETCH NEXT $2 ROWS ONLY`,
      [conversationId, limit, offset],
    );
    return rows.map(mapRow);
  }

  /**
   * Último «el bot retomará la atención». El evento es la señal; el texto
   * cubre filas viejas que tengan el mismo cuerpo.
   */
  async findLatestReturnToBot(conversationId, options = {}) {
    const { transaction } = options;
    const { rows } = await query(
      `SELECT TOP (1) *
       FROM dbo.conversation_messages
       WHERE conversation_id = $1
         AND sender_type = N'system'
         AND (
           (ISJSON(metadata_json) = 1 AND JSON_VALUE(metadata_json, '$.event') = $2)
           OR body = $3
         )
       ORDER BY created_at DESC`,
      [conversationId, RETURN_TO_BOT_EVENT, RETURN_TO_BOT_BODY],
      { transaction },
    );
    return mapRow(rows[0]);
  }

  /** Outbound estrictamente posteriores a un cierre. El propio system no entra. */
  async listOutboundSince(conversationId, since, options = {}) {
    const { transaction } = options;
    const { rows } = await query(
      `SELECT *
       FROM dbo.conversation_messages
       WHERE conversation_id = $1
         AND created_at > $2
         AND direction = N'outbound'
         AND sender_type IN (N'bot', N'agent')
       ORDER BY created_at ASC`,
      [conversationId, since],
      { transaction },
    );
    return rows.map(mapRow);
  }

  async countByConversationId(conversationId) {
    const { rows } = await query(
      `SELECT COUNT(*) AS total FROM dbo.conversation_messages WHERE conversation_id = $1`,
      [conversationId],
    );
    return Number(rows[0]?.total ?? 0);
  }

  /** Últimos N mensajes en orden cronológico ascendente (sin COUNT global). */
  async listLatestTail(conversationId, limit = 200) {
    const bounded = Math.min(Math.max(Number(limit) || 200, 1), 500);
    const { rows } = await query(
      `SELECT TOP (${bounded + 1}) *
       FROM dbo.conversation_messages
       WHERE conversation_id = $1
       ORDER BY created_at DESC, id DESC`,
      [conversationId],
    );
    const hasMoreBefore = rows.length > bounded;
    const slice = rows.slice(0, bounded).reverse();
    return { items: slice.map(mapRow), hasMoreBefore };
  }

  /**
   * Último mensaje por conversación (evita N+1 en listado).
   * @param {string[]} conversationIds
   */
  async getLastMessageByConversationIds(conversationIds) {
    if (!conversationIds?.length) return new Map();

    const placeholders = conversationIds.map((_, idx) => `$${idx + 1}`).join(', ');
    const { rows } = await query(
      `WITH ranked AS (
        SELECT m.*,
          ROW_NUMBER() OVER (PARTITION BY m.conversation_id ORDER BY m.created_at DESC) AS rn
        FROM dbo.conversation_messages m
        WHERE m.conversation_id IN (${placeholders})
      )
      SELECT * FROM ranked WHERE rn = 1`,
      conversationIds,
    );

    const map = new Map();
    for (const row of rows) {
      const mapped = mapRow(row);
      map.set(mapped.conversationId, mapped);
    }
    return map;
  }
}

const conversationMessageRepository = new ConversationMessageRepository();
export default conversationMessageRepository;
