import sessionService from '../session.service.js';
import conversationSheetExportRepository from '../../repositories/conversation-sheet-export.repository.js';
import { config } from '../../config.js';
import { rehydrateExportSessionFromConversation } from '../export-session-merge.service.js';
import { SHEET_EXPORT_OUTCOMES } from '../sheet-export-outcome.js';

const HUMAN_ESCALATION_STATUSES = new Set(['human_handoff', 'fallback_handoff']);

export { HUMAN_ESCALATION_STATUSES };

export async function prepareExportRuntime(service, userId, context, perfContext) {
  const activeRuntimeSession = sessionService.getSession(userId, perfContext);
  let runtimeSession = activeRuntimeSession;
  let conversation = await service._resolveConversationForSession(userId, runtimeSession, context);
  const historicalExport = Boolean(context.exportHistorical) || conversation?.status === 'closed';
  const exportConversationId = context.conversationId || conversation?.id || null;
  const mutateRuntimeSession = !historicalExport
    && (!exportConversationId || !activeRuntimeSession?.conversationId
      || String(activeRuntimeSession.conversationId) === String(exportConversationId));

  if (historicalExport && conversation) {
    runtimeSession = await rehydrateExportSessionFromConversation(conversation);
    if (!runtimeSession) {
      return {
        done: true,
        result: {
          exported: false,
          reason: 'historical_context_missing',
          outcome: 'historical_context_missing',
          skipped: true,
        },
      };
    }
  } else if (!runtimeSession && conversation) {
    runtimeSession = await rehydrateExportSessionFromConversation(conversation);
  }

  if (!runtimeSession) {
    return {
      done: true,
      result: { exported: false, reason: 'no_session', outcome: 'no_session' },
    };
  }

  return {
    done: false,
    activeRuntimeSession,
    runtimeSession,
    conversation,
    historicalExport,
    mutateRuntimeSession,
  };
}

function alreadyExportedOutcome(verified) {
  return {
    exported: false,
    reason: 'already_exported',
    outcome: verified ? 'already_exported_verified' : 'duplicate_prevented',
  };
}

async function ledgerExportVerified(conversationId) {
  if (!(conversationId && conversationSheetExportRepository.isEnabled())) return false;
  const ledger = await conversationSheetExportRepository.findLatestByConversationAndTab(
    conversationId,
    config.googleSheetsTabName,
  );
  return Boolean(
    ledger?.sheetRowNumber
    && ledger?.coordinatorState === 'confirmed'
    && ['appended', 'updated', 'reconciled', 'confirmed'].includes(String(ledger?.exportStatus || '')),
  );
}

export async function skipIfAlreadyExported(input) {
  const { historicalExport, runtimeSession, conversation, finalStatus } = input;
  const alreadyExported = historicalExport ? false : Boolean(runtimeSession.exportedAt);
  const canEscalateAfterExport = alreadyExported
    && HUMAN_ESCALATION_STATUSES.has(finalStatus)
    && !HUMAN_ESCALATION_STATUSES.has(runtimeSession.finalStatus);
  const canRetryAfterFailure = Boolean(runtimeSession.exportErrorAt || runtimeSession.exportPendingAt);

  if (alreadyExported && !canEscalateAfterExport && !canRetryAfterFailure) {
    const verified = await ledgerExportVerified(conversation?.id || null);
    return {
      alreadyExported,
      canEscalateAfterExport,
      result: alreadyExportedOutcome(verified),
    };
  }
  return { alreadyExported, canEscalateAfterExport, result: null };
}

function identityRejected() {
  return {
    exported: false,
    reason: 'identity_rejected',
    outcome: SHEET_EXPORT_OUTCOMES.IDENTITY_CONFLICT,
    skipped: true,
  };
}

export async function resolveExportIdentity(service, userId, context, runtimeSession, conversation) {
  if (context.conversationId && !conversation) return { rejected: identityRejected() };
  const resolved = conversation || await service._resolveConversationForSession(userId, runtimeSession, context);
  if (context.conversationId && (!resolved || resolved.id !== context.conversationId)) {
    return { rejected: identityRejected() };
  }
  return { conversation: resolved, conversationId: resolved?.id ?? null };
}
