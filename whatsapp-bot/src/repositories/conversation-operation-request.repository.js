/** @typedef {import('../types/persistence-options.js').TransactionOptions} TransactionOptions */
import { query } from '../db/index.js';

function mapRow(row) {
  if (!row) return null;
  return {
    actorAgentId: row.actor_agent_id,
    requestHash: row.request_hash,
  };
}

class ConversationOperationRequestRepository {
  async find(conversationId, operation, clientRequestId, options = {}) {
    const { transaction } = options;
    const { rows } = await query(
      `SELECT TOP (1) actor_agent_id, request_hash
       FROM dbo.conversation_operation_requests
       WHERE conversation_id = $1 AND operation = $2 AND client_request_id = $3`,
      [conversationId, operation, clientRequestId],
      { transaction },
    );
    return mapRow(rows[0]);
  }

  async insert(entry, options = {}) {

    const { transaction } = options;
    await query(
      `INSERT INTO dbo.conversation_operation_requests (
        conversation_id, operation, client_request_id, actor_agent_id, request_hash
      ) VALUES ($1, $2, $3, $4, $5)`,
      [
        entry.conversationId,
        entry.operation,
        entry.clientRequestId,
        entry.actorAgentId,
        entry.requestHash,
      ],
      { transaction },
    );
  }
}

const conversationOperationRequestRepository = new ConversationOperationRequestRepository();
export default conversationOperationRequestRepository;
