/**
 * Read-only production snapshot for DIN-445 (run inside whatsapp-bot container).
 */
import { query, closePool } from '../src/db/index.js';

async function run(label, sql) {
  const { rows } = await query(sql);
  console.log(`\n=== ${label} ===`);
  console.log(JSON.stringify(rows, null, 2));
}

const queries = [
  ['conversation_by_status', `SELECT status, COUNT(*) AS cnt FROM dbo.conversations GROUP BY status ORDER BY cnt DESC`],
  ['closed_conversations', `SELECT COUNT(*) AS closed FROM dbo.conversations WHERE status = 'closed'`],
  ['sheet_final_status', `SELECT final_status, export_status, COUNT(*) AS cnt FROM dbo.conversation_sheet_exports GROUP BY final_status, export_status ORDER BY cnt DESC`],
  ['sessions_by_status', `SELECT status, COUNT(*) AS cnt FROM dbo.conversation_sessions GROUP BY status ORDER BY cnt DESC`],
  ['top_current_nodes', `SELECT TOP 25 current_node_key, status, COUNT(*) AS cnt FROM dbo.conversations GROUP BY current_node_key, status ORDER BY cnt DESC`],
  ['idle_buckets_non_closed', `
    SELECT
      CASE
        WHEN last_message_at IS NULL THEN 'no_last_message'
        WHEN last_message_at >= DATEADD(hour, -1, SYSUTCDATETIME()) THEN 'under_1h'
        WHEN last_message_at >= DATEADD(hour, -24, SYSUTCDATETIME()) THEN 'h1_24'
        WHEN last_message_at >= DATEADD(day, -7, SYSUTCDATETIME()) THEN 'd1_7'
        ELSE 'over_7d'
      END AS bucket,
      COUNT(*) AS cnt
    FROM dbo.conversations
    WHERE status <> 'closed'
    GROUP BY
      CASE
        WHEN last_message_at IS NULL THEN 'no_last_message'
        WHEN last_message_at >= DATEADD(hour, -1, SYSUTCDATETIME()) THEN 'under_1h'
        WHEN last_message_at >= DATEADD(hour, -24, SYSUTCDATETIME()) THEN 'h1_24'
        WHEN last_message_at >= DATEADD(day, -7, SYSUTCDATETIME()) THEN 'd1_7'
        ELSE 'over_7d'
      END
    ORDER BY bucket`],
  ['exports_abandoned_conversation_still_bot', `
    SELECT COUNT(*) AS cnt
    FROM dbo.conversation_sheet_exports e
    INNER JOIN dbo.conversations c ON c.id = e.conversation_id
    WHERE c.status = 'bot' AND e.final_status = 'abandoned'`],
  ['classification_modality_query', `
    SELECT TOP 20 modality, primary_query, COUNT(*) AS cnt
    FROM dbo.conversation_classifications
    WHERE is_active = 1
    GROUP BY modality, primary_query
    ORDER BY cnt DESC`],
  ['classification_node_reason', `
    SELECT TOP 20 matched_node, specific_reason, COUNT(*) AS cnt
    FROM dbo.conversation_classifications
    WHERE is_active = 1
    GROUP BY matched_node, specific_reason
    ORDER BY cnt DESC`],
  ['message_count_stats', `
    SELECT
      AVG(CAST(msg_cnt AS float)) AS avg_msgs,
      MAX(msg_cnt) AS max_msgs,
      MIN(msg_cnt) AS min_msgs
    FROM (
      SELECT conversation_id, COUNT(*) AS msg_cnt
      FROM dbo.conversation_messages
      GROUP BY conversation_id
    ) x`],
  ['conversation_duration_minutes', `
    SELECT
      AVG(CAST(DATEDIFF(minute, started_at, last_message_at) AS float)) AS avg_minutes,
      MAX(DATEDIFF(minute, started_at, last_message_at)) AS max_minutes
    FROM dbo.conversations
    WHERE last_message_at IS NOT NULL`],
  ['handoffs_by_status', `SELECT status, COUNT(*) AS cnt FROM dbo.human_handoffs GROUP BY status ORDER BY cnt DESC`],
  ['resolved_handoffs_without_closed_conv', `
    SELECT COUNT(*) AS cnt
    FROM dbo.human_handoffs h
    INNER JOIN dbo.conversations c ON c.id = h.conversation_id
    WHERE h.status = 'resolved' AND c.status <> 'closed'`],
  ['recent_30d_exports', `
    SELECT final_status, COUNT(*) AS cnt
    FROM dbo.conversation_sheet_exports
    WHERE created_at >= DATEADD(day, -30, SYSUTCDATETIME())
    GROUP BY final_status
    ORDER BY cnt DESC`],
  ['non_abandoned_exports_ever', `
    SELECT COUNT(*) AS cnt
    FROM dbo.conversation_sheet_exports
    WHERE final_status <> 'abandoned'`],
];

for (const [label, sql] of queries) {
  await run(label, sql);
}

await closePool();