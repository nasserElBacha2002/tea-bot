import conversationRepository from '../../repositories/conversation.repository.js';
import {
  shouldPersistEscalationExportedAt,
  shouldPersistPrimaryExportedAt,
  isRecoverableExportOutcome,
} from '../sheet-export-outcome.js';
import {
  classifyClosureFromFinalStatus,
  CLOSURE_OUTCOMES,
} from '../../utils/conversation-closure-outcome.js';

export function buildExportSessionPatch(classified, alreadyExported, finalStatus, context, nowIso) {
  const sessionPatch = {
    finalStatus,
    finalReason: context.reason || '',
  };
  if (shouldPersistPrimaryExportedAt(classified.outcome) && !alreadyExported) {
    sessionPatch.exportedAt = nowIso;
    sessionPatch.exportErrorAt = null;
    sessionPatch.exportErrorMessage = null;
    sessionPatch.exportPendingAt = null;
  } else if (shouldPersistEscalationExportedAt(classified.outcome)) {
    sessionPatch.exportedEscalationAt = nowIso;
    sessionPatch.exportErrorAt = null;
    sessionPatch.exportPendingAt = null;
  } else if (isRecoverableExportOutcome(classified.outcome, classified.reason)) {
    sessionPatch.exportPendingAt = nowIso;
    sessionPatch.exportErrorAt = nowIso;
    sessionPatch.exportErrorMessage = String(classified.reason || classified.outcome).slice(0, 500);
  } else if (classified.outcome === 'intentionally_disabled') {
    sessionPatch.exportPendingAt = nowIso;
  }
  return sessionPatch;
}

export async function persistEpisodeClosureIfNeeded(classified, conversationId, finalStatus, context, nowIso) {
  const exportConfirmed = classified.exported
    || shouldPersistPrimaryExportedAt(classified.outcome)
    || shouldPersistEscalationExportedAt(classified.outcome);
  if (!(exportConfirmed && conversationId)) return;
  const { closureOutcome, closureReasonCode } = classifyClosureFromFinalStatus(finalStatus, context.reason);
  if (!closureOutcome || closureOutcome === CLOSURE_OUTCOMES.unknown) return;
  try {
    await conversationRepository.recordEpisodeClosure(conversationId, {
      closureOutcome,
      closureReasonCode,
      episodeEndedAt: nowIso,
    });
  } catch (closureErr) {
    // The export is already confirmed; keep its outcome if the secondary closure write fails.
    console.warn(
      `[ConversationExport] episode_closure_persist_failed conversationId=${conversationId}: ${closureErr instanceof Error ? closureErr.message : String(closureErr)}`,
    );
  }
}

export function logExportOutcome(classified, input) {
  const { finalStatus, conversationId, exportSessionSource, trackingConflict, res } = input;
  if (classified.skipped) {
    console.warn(
      `[ConversationExport] skip conversationId=${conversationId || '—'} outcome=${classified.outcome} reason=${classified.reason || ''}`,
    );
    return;
  }
  if (!classified.exported) return;
  console.log(
    `[ConversationExport] exported status=${finalStatus} conversationId=${conversationId || '—'}`
    + ` outcome=${classified.outcome}`
    + ` sessionSource=${exportSessionSource}`
    + (trackingConflict ? ' trackingConflict=1' : '')
    + ('operation' in res && res.operation ? ` sheetOp=${res.operation}` : ''),
  );
}
