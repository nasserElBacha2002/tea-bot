/** @typedef {import('../types/persistence-options.js').TransactionOptions} TransactionOptions */
import { query as defaultQuery } from '../db/index.js';

const FENCE_SQL = `
UPDATE dbo.provider_webhook_events
 SET updated_at = SYSUTCDATETIME()
 OUTPUT INSERTED.id
 WHERE id = $1
   AND status = N'PROCESSING'
   AND attempts = $2
`;

class InboundLeaseRepository {
  async fenceProcessingEvent(lease, options = {}) {
    const { transaction, query: dbQuery = defaultQuery } = options;
    const { rows } = await dbQuery(
      FENCE_SQL,
      [lease.id, lease.attempts],
      { transaction },
    );
    return rows[0] || null;
  }
}

const inboundLeaseRepository = new InboundLeaseRepository();
export default inboundLeaseRepository;
