import googleSheetsService from '../googleSheets.service.js';
import conversationSheetFormatterService from '../conversationSheetFormatter.service.js';
import conversationSheetExportRepository from '../../repositories/conversation-sheet-export.repository.js';
import { resolveContactEmail } from '../contact-email.service.js';
import { config } from '../../config.js';
import classificationReconciliationService from '../conversationClassification/classificationReconciliation.service.js';
import conversationSheetExportService from '../conversationSheetExport.service.js';
import {
  formatDetalleForExport,
  pickExportClassification,
} from '../conversationClassification/classificationResolver.service.js';
import { buildExportSession } from '../export-session-merge.service.js';

export async function buildFormattedExport(input) {
  const {
    service,
    finalStatus,
    context,
    runtimeSession,
    conversation,
    conversationId,
    nowIso,
  } = input;
  const { session, source: exportSessionSource, conflict: trackingConflict } = await buildExportSession({
    session: runtimeSession,
    conversationId,
    conversation,
  });
  const flow = await service._resolveFlowForLabels(session, context);
  const contactEmail = conversation ? await resolveContactEmail(conversation) : null;
  const shouldClassify =
    config.conversationClassificationMode !== 'legacy'
    || config.conversationClassificationLoggingEnabled
    || config.conversationClassificationMetricsEnabled
    || Boolean(conversationId);

  const classificationResolution = shouldClassify
    ? await classificationReconciliationService.classifySessionForExport(
      session,
      conversationId,
      { persist: Boolean(conversationId) },
    )
    : null;
  const useV2Export = config.conversationClassificationMode === 'enabled';
  const exportClassification = useV2Export && classificationResolution
    ? pickExportClassification(classificationResolution, 'enabled')
    : null;
  const formatted = conversationSheetFormatterService.formatHumanRecord({
    session,
    finalStatus,
    context,
    nowIso,
    flow,
    contactEmail,
    conversationId,
    exportClassification: useV2Export ? exportClassification : null,
    detalleConsulta: exportClassification ? formatDetalleForExport(exportClassification) : null,
  });
  return {
    session,
    exportSessionSource,
    trackingConflict,
    classificationResolution,
    formatted,
    sheetsEnabled: googleSheetsService.isEnabled() && googleSheetsService.hasRequiredConfig(),
  };
}

export async function syncHumanSheetRow(input) {
  const { conversationId, finalStatus, formatted, canEscalateAfterExport } = input;
  const useIdempotentExport = conversationSheetExportRepository.isEnabled() && Boolean(conversationId);
  if (useIdempotentExport) {
    return conversationSheetExportService.syncFormattedRow({
      conversationId,
      finalStatus,
      headers: formatted.headers,
      row: formatted.row,
      escalation: canEscalateAfterExport,
    });
  }
  return googleSheetsService.appendConversationRow(formatted.row, {
    headers: formatted.headers,
  });
}
