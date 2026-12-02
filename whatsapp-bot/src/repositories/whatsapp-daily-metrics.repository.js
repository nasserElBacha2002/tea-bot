import { query } from '../db/index.js';

const WINDOW_SQL = `
WITH bounds AS (
  SELECT
    CAST(($1 AT TIME ZONE 'UTC') AT TIME ZONE $3 AS date) AS end_day_ar
),
span AS (
  SELECT
    DATEADD(day, -($2 - 1), b.end_day_ar) AS start_day_ar,
    b.end_day_ar AS end_day_ar,
    CAST(DATEADD(day, -($2 - 1), b.end_day_ar) AS datetime2)
      AT TIME ZONE $3 AT TIME ZONE 'UTC' AS start_utc,
    DATEADD(day, 1, CAST(b.end_day_ar AS datetime2))
      AT TIME ZONE $3 AT TIME ZONE 'UTC' AS end_utc_exclusive
  FROM bounds b
)
SELECT
  CONVERT(varchar(10), s.start_day_ar, 23) AS start_day_ar,
  CONVERT(varchar(10), s.end_day_ar, 23) AS end_day_ar,
  s.start_utc,
  s.end_utc_exclusive
FROM span s;
`;

const DAILY_MESSAGES_SQL = `
WITH bounds AS (
  SELECT
    CAST(($1 AT TIME ZONE 'UTC') AT TIME ZONE $3 AS date) AS end_day_ar
),
span AS (
  SELECT
    DATEADD(day, -($2 - 1), b.end_day_ar) AS start_day_ar,
    b.end_day_ar AS end_day_ar,
    CAST(DATEADD(day, -($2 - 1), b.end_day_ar) AS datetime2)
      AT TIME ZONE $3 AT TIME ZONE 'UTC' AS start_utc,
    DATEADD(day, 1, CAST(b.end_day_ar AS datetime2))
      AT TIME ZONE $3 AT TIME ZONE 'UTC' AS end_utc_exclusive
  FROM bounds b
),
scoped AS (
  SELECT
    m.conversation_id,
    m.direction,
    m.sender_type,
    CAST((m.created_at AT TIME ZONE 'UTC') AT TIME ZONE $3 AS date) AS day_ar
  FROM dbo.conversation_messages m
  INNER JOIN dbo.conversations c ON c.id = m.conversation_id
  CROSS JOIN span s
  WHERE c.channel = N'whatsapp'
    AND c.provider = N'twilio'
    AND m.created_at >= s.start_utc
    AND m.created_at < s.end_utc_exclusive
)
SELECT
  CONVERT(varchar(10), day_ar, 23) AS day_ar,
  SUM(CASE WHEN direction = N'inbound' THEN 1 ELSE 0 END) AS inbound,
  SUM(CASE WHEN direction = N'outbound' THEN 1 ELSE 0 END) AS outbound,
  SUM(CASE WHEN direction = N'outbound' AND sender_type = N'bot' THEN 1 ELSE 0 END) AS outbound_bot,
  SUM(CASE WHEN direction = N'outbound' AND sender_type = N'agent' THEN 1 ELSE 0 END) AS outbound_agent,
  SUM(CASE WHEN direction = N'outbound' AND sender_type = N'system' THEN 1 ELSE 0 END) AS outbound_system,
  COUNT(DISTINCT conversation_id) AS unique_conversations
FROM scoped
GROUP BY day_ar
ORDER BY day_ar;
`;

const RANGE_WINDOW_SQL = `
SELECT
  CONVERT(varchar(10), CAST($1 AS date), 23) AS start_day_ar,
  CONVERT(varchar(10), CAST($2 AS date), 23) AS end_day_ar,
  CAST(CAST($1 AS datetime2) AT TIME ZONE $3 AT TIME ZONE 'UTC' AS datetime2) AS start_utc,
  DATEADD(day, 1, CAST($2 AS datetime2))
    AT TIME ZONE $3 AT TIME ZONE 'UTC' AS end_utc_exclusive;
`;

const DAILY_MESSAGES_RANGE_SQL = `
WITH span AS (
  SELECT
    CAST($1 AS date) AS start_day_ar,
    CAST($2 AS date) AS end_day_ar,
    CAST(CAST($1 AS datetime2) AT TIME ZONE $3 AT TIME ZONE 'UTC' AS datetime2) AS start_utc,
    DATEADD(day, 1, CAST($2 AS datetime2))
      AT TIME ZONE $3 AT TIME ZONE 'UTC' AS end_utc_exclusive
),
scoped AS (
  SELECT
    m.conversation_id,
    m.direction,
    m.sender_type,
    CAST((m.created_at AT TIME ZONE 'UTC') AT TIME ZONE $3 AS date) AS day_ar
  FROM dbo.conversation_messages m
  INNER JOIN dbo.conversations c ON c.id = m.conversation_id
  CROSS JOIN span s
  WHERE c.channel = N'whatsapp'
    AND c.provider = N'twilio'
    AND m.created_at >= s.start_utc
    AND m.created_at < s.end_utc_exclusive
)
SELECT
  CONVERT(varchar(10), day_ar, 23) AS day_ar,
  SUM(CASE WHEN direction = N'inbound' THEN 1 ELSE 0 END) AS inbound,
  SUM(CASE WHEN direction = N'outbound' THEN 1 ELSE 0 END) AS outbound,
  SUM(CASE WHEN direction = N'outbound' AND sender_type = N'bot' THEN 1 ELSE 0 END) AS outbound_bot,
  SUM(CASE WHEN direction = N'outbound' AND sender_type = N'agent' THEN 1 ELSE 0 END) AS outbound_agent,
  SUM(CASE WHEN direction = N'outbound' AND sender_type = N'system' THEN 1 ELSE 0 END) AS outbound_system,
  COUNT(DISTINCT conversation_id) AS unique_conversations
FROM scoped
GROUP BY day_ar
ORDER BY day_ar;
`;

const DELIVERY_BY_DAY_SQL = `
WITH bounds AS (
  SELECT
    CAST(($1 AT TIME ZONE 'UTC') AT TIME ZONE $3 AS date) AS end_day_ar
),
span AS (
  SELECT
    DATEADD(day, -($2 - 1), b.end_day_ar) AS start_day_ar,
    b.end_day_ar AS end_day_ar,
    CAST(DATEADD(day, -($2 - 1), b.end_day_ar) AS datetime2)
      AT TIME ZONE $3 AT TIME ZONE 'UTC' AS start_utc,
    DATEADD(day, 1, CAST(b.end_day_ar AS datetime2))
      AT TIME ZONE $3 AT TIME ZONE 'UTC' AS end_utc_exclusive
  FROM bounds b
)
SELECT
  CONVERT(varchar(10),
    CAST((d.status_at AT TIME ZONE 'UTC') AT TIME ZONE $3 AS date),
    23
  ) AS day_ar,
  d.status,
  COUNT(*) AS sid_count
FROM dbo.message_delivery_status d
CROSS JOIN span s
WHERE d.provider = N'twilio'
  AND d.status_at >= s.start_utc
  AND d.status_at < s.end_utc_exclusive
GROUP BY
  CAST((d.status_at AT TIME ZONE 'UTC') AT TIME ZONE $3 AS date),
  d.status
ORDER BY day_ar, d.status;
`;

class WhatsAppDailyMetricsRepository {
  async queryWindow(params) {
    return query(WINDOW_SQL, params);
  }

  async queryDailyMessages(params) {
    return query(DAILY_MESSAGES_SQL, params);
  }

  async queryDeliveryByDay(params) {
    return query(DELIVERY_BY_DAY_SQL, params);
  }

  async queryRangeWindow(params) {
    return query(RANGE_WINDOW_SQL, params);
  }

  async queryDailyMessagesRange(params) {
    return query(DAILY_MESSAGES_RANGE_SQL, params);
  }
}

const whatsappDailyMetricsRepository = new WhatsAppDailyMetricsRepository();
export default whatsappDailyMetricsRepository;
