import sessionService from '../session.service.js';
import {
  classifySheetSyncResult,
  isRecoverableExportException,
  SHEET_EXPORT_OUTCOMES,
} from '../sheet-export-outcome.js';
import { appendRawExportIfNeeded } from './raw-export.js';
import {
  buildExportSessionPatch,
  persistEpisodeClosureIfNeeded,
  logExportOutcome,
} from './session-patch.js';

export async function commitSuccessfulExport(input) {
  const classified = classifySheetSyncResult(input.res, {
    sheetsEnabled: input.payload.sheetsEnabled,
    escalation: input.canEscalateAfterExport,
  });
  await appendRawExportIfNeeded({
    userId: input.userId,
    finalStatus: input.finalStatus,
    context: input.context,
    session: input.payload.session,
    conversationId: input.conversationId,
    nowIso: input.nowIso,
    formatted: input.payload.formatted,
    sheetsEnabled: input.payload.sheetsEnabled,
  });
  const sessionPatch = buildExportSessionPatch(
    classified,
    input.alreadyExported,
    input.finalStatus,
    input.context,
    input.nowIso,
  );
  logExportOutcome(classified, {
    finalStatus: input.finalStatus,
    conversationId: input.conversationId,
    exportSessionSource: input.payload.exportSessionSource,
    trackingConflict: input.payload.trackingConflict,
    res: input.res,
  });
  await persistEpisodeClosureIfNeeded(
    classified,
    input.conversationId,
    input.finalStatus,
    input.context,
    input.nowIso,
  );
  if (input.mutateRuntimeSession) {
    await sessionService.updateSession(input.userId, sessionPatch, input.perfContext);
  }
  return {
    exported: classified.exported,
    skipped: classified.skipped,
    reason: classified.reason || '',
    outcome: classified.outcome,
    classification: input.payload.classificationResolution?.classification || null,
    shadowDiff: input.payload.classificationResolution?.shadowDiff || false,
  };
}

export async function handleExportException(input) {
  const recoverable = isRecoverableExportException(input.error);
  const outcome = recoverable
    ? SHEET_EXPORT_OUTCOMES.RECOVERABLE_ERROR
    : SHEET_EXPORT_OUTCOMES.DEFINITIVE_ERROR;
  console.error(
    `[ConversationExport] failed status=${input.finalStatus} conversationId=${input.conversationId || '—'}: ${input.error.message}`,
  );
  if (input.mutateRuntimeSession) {
    await sessionService.updateSession(
      input.userId,
      {
        exportErrorAt: input.nowIso,
        exportErrorMessage: input.error.message.slice(0, 500),
        exportPendingAt: input.nowIso,
      },
      input.perfContext,
    );
  }
  return {
    exported: false,
    skipped: recoverable,
    reason: recoverable ? 'recoverable_error' : 'error',
    outcome,
    error: input.error.message,
  };
}
