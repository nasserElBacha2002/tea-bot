import {
  prepareExportRuntime,
  skipIfAlreadyExported,
  resolveExportIdentity,
} from './runtime.js';
import { buildFormattedExport, syncHumanSheetRow } from './format.js';
import { commitSuccessfulExport, handleExportException } from './commit.js';

/**
 * @param {object} service
 */
export async function runExportFinalizedConversation(service, userId, finalStatus, context = {}, perfContext = null) {
  const prep = await prepareExportRuntime(service, userId, context, perfContext);
  if (prep.done) return prep.result;

  const skip = await skipIfAlreadyExported({
    historicalExport: prep.historicalExport,
    runtimeSession: prep.runtimeSession,
    conversation: prep.conversation,
    finalStatus,
  });
  if (skip.result) return skip.result;

  const identity = await resolveExportIdentity(
    service,
    userId,
    context,
    prep.runtimeSession,
    prep.conversation,
  );
  if (identity.rejected) return identity.rejected;

  const nowIso = new Date().toISOString();
  const payload = await buildFormattedExport({
    service,
    finalStatus,
    context,
    runtimeSession: prep.runtimeSession,
    conversation: identity.conversation,
    conversationId: identity.conversationId,
    nowIso,
  });

  try {
    const res = await syncHumanSheetRow({
      conversationId: identity.conversationId,
      finalStatus,
      formatted: payload.formatted,
      canEscalateAfterExport: skip.canEscalateAfterExport,
    });
    return commitSuccessfulExport({
      userId,
      finalStatus,
      context,
      perfContext,
      mutateRuntimeSession: prep.mutateRuntimeSession,
      alreadyExported: skip.alreadyExported,
      canEscalateAfterExport: skip.canEscalateAfterExport,
      conversationId: identity.conversationId,
      nowIso,
      payload,
      res,
    });
  } catch (error) {
    return handleExportException({
      error,
      userId,
      finalStatus,
      conversationId: identity.conversationId,
      nowIso,
      mutateRuntimeSession: prep.mutateRuntimeSession,
      perfContext,
    });
  }
}
