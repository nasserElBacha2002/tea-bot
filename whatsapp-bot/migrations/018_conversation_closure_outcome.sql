-- DIN-445: resultado de episodio (distinto de status operativo bot/assigned/closed)

IF COL_LENGTH('dbo.conversations', 'closure_outcome') IS NULL
BEGIN
  ALTER TABLE dbo.conversations
    ADD closure_outcome NVARCHAR(32) NULL;
END;
GO

IF COL_LENGTH('dbo.conversations', 'closure_reason_code') IS NULL
BEGIN
  ALTER TABLE dbo.conversations
    ADD closure_reason_code NVARCHAR(64) NULL;
END;
GO

IF COL_LENGTH('dbo.conversations', 'episode_ended_at') IS NULL
BEGIN
  ALTER TABLE dbo.conversations
    ADD episode_ended_at DATETIME2 NULL;
END;
GO

SET QUOTED_IDENTIFIER ON;
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = N'idx_conversations_episode_ended_at'
    AND object_id = OBJECT_ID(N'dbo.conversations')
)
  CREATE INDEX idx_conversations_episode_ended_at
    ON dbo.conversations (episode_ended_at DESC)
    WHERE episode_ended_at IS NOT NULL;
GO

IF OBJECT_ID(N'dbo.conversation_sheet_exports', N'U') IS NOT NULL
BEGIN
  ;WITH latest AS (
    SELECT
      conversation_id,
      final_status,
      exported_at,
      created_at,
      export_status,
      ROW_NUMBER() OVER (
        PARTITION BY conversation_id
        ORDER BY COALESCE(exported_at, created_at) DESC, created_at DESC
      ) AS rn
    FROM dbo.conversation_sheet_exports
    WHERE export_status IN (N'appended', N'updated', N'reconciled', N'confirmed')
      AND final_status IS NOT NULL
      AND LTRIM(RTRIM(final_status)) <> N''
  )
  UPDATE c
  SET
    closure_reason_code = l.final_status,
    closure_outcome = CASE
      WHEN l.final_status IN (N'completed', N'info_provided') THEN N'resolved'
      WHEN l.final_status IN (N'human_handoff', N'fallback_handoff') THEN N'escalated'
      WHEN l.final_status = N'error' THEN N'error'
      WHEN l.final_status IN (N'abandoned', N'cancelled_by_user', N'inactivity_timeout') THEN N'unresolved'
      ELSE N'unknown'
    END,
    episode_ended_at = COALESCE(l.exported_at, l.created_at)
  FROM dbo.conversations c
  INNER JOIN latest l ON l.conversation_id = c.id AND l.rn = 1
  WHERE c.episode_ended_at IS NULL;
END;
GO