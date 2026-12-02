import googleSheetsService from '../googleSheets.service.js';
import conversationSheetExportRepository from '../../repositories/conversation-sheet-export.repository.js';
import classificationLoggingService from '../conversationClassification/classificationLogging.service.js';
import classificationMetricsService from '../conversationClassification/classificationMetrics.service.js';
import { resolveSheetRowByConversationId } from '../sheet-row-identity.service.js';
import { mapRowValuesToSheetHeaders } from '../conversation-sheet-export.logic.js';
import { SHEET_EXPORT_OUTCOMES } from '../sheet-export-outcome.js';
import { buildFailureResult } from './acquire-coordinator.js';

function parseRowNumberFromUpdatedRange(updatedRange) {
  const match = String(updatedRange || '').match(/![A-Z]+(\d+)(?::|$)/i);
  return match ? Number(match[1]) : null;
}

async function recoverLostAppend(service, input, conversationId, finalStatus, coordinatorRecord, workerId) {
  const afterAppend = await service._readSheetContext(input.tabName, input.headers);
  const afterResolved = resolveSheetRowByConversationId(
    afterAppend.headers,
    afterAppend.dataRows,
    conversationId,
  );
  if (afterResolved.status === 'unique') {
    if (coordinatorRecord?.id) {
      const confirmed = await conversationSheetExportRepository.confirmCoordinator(coordinatorRecord.id, {
        sheetRowNumber: afterResolved.sheetRow,
        exportStatus: 'reconciled',
        finalStatus,
        exportedAt: new Date(),
        lastSyncAt: new Date(),
      }, workerId);
      if (!confirmed) {
        return buildFailureResult(SHEET_EXPORT_OUTCOMES.AMBIGUOUS_WRITE, 'coordinator_confirm_rejected');
      }
    }
    return {
      skipped: false,
      exported: true,
      outcome: SHEET_EXPORT_OUTCOMES.CONFIRMED,
      operation: 'reconcile',
      sheetRow: afterResolved.sheetRow,
      ambiguousRecovered: true,
    };
  }
  if (coordinatorRecord?.id) {
    await conversationSheetExportRepository.markCoordinatorAmbiguous(coordinatorRecord.id, workerId);
  }
  return buildFailureResult(SHEET_EXPORT_OUTCOMES.AMBIGUOUS_WRITE, 'append_response_lost');
}

export async function applySheetAppend(service, input) {
  const {
    conversationId, finalStatus, headers, row, sheetHeaders, escalation, coordinatorRecord, workerId,
  } = input;
  const appendRow = mapRowValuesToSheetHeaders(sheetHeaders, headers, row);
  let res;
  try {
    res = await googleSheetsService.appendConversationRow(appendRow, { headers: sheetHeaders });
  } catch (error) {
    if (coordinatorRecord?.id) {
      await conversationSheetExportRepository.markCoordinatorAmbiguous(coordinatorRecord.id, workerId);
    }
    const timeout = ['ETIMEDOUT', 'ECONNRESET', 'ENOTFOUND'].includes(String(error?.code || ''));
    return buildFailureResult(
      timeout ? SHEET_EXPORT_OUTCOMES.RECOVERABLE_ERROR : SHEET_EXPORT_OUTCOMES.AMBIGUOUS_WRITE,
      error?.message || 'append_failed',
    );
  }
  const appendedRowNumber = parseRowNumberFromUpdatedRange(res.updatedRange);
  if (!appendedRowNumber) {
    return recoverLostAppend(service, input, conversationId, finalStatus, coordinatorRecord, workerId);
  }

  if (conversationSheetExportRepository.isEnabled() && conversationId && !res.skipped && coordinatorRecord?.id) {
    const confirmed = await conversationSheetExportRepository.confirmCoordinator(coordinatorRecord.id, {
      sheetRowNumber: appendedRowNumber,
      exportStatus: 'appended',
      finalStatus,
      exportedAt: new Date(),
      lastSyncAt: new Date(),
    }, workerId);
    if (!confirmed) {
      return buildFailureResult(SHEET_EXPORT_OUTCOMES.AMBIGUOUS_WRITE, 'coordinator_confirm_rejected');
    }
  }

  classificationMetricsService.recordSheetOperation('append');
  classificationLoggingService.logSheetOperation({
    conversationId,
    sheetOperation: 'append',
    sheetRow: appendedRowNumber,
    success: !res.skipped,
    outcome: SHEET_EXPORT_OUTCOMES.CONFIRMED,
  });

  return {
    ...res,
    skipped: false,
    exported: true,
    operation: 'append',
    sheetRow: appendedRowNumber,
    outcome: escalation ? SHEET_EXPORT_OUTCOMES.ESCALATION_CONFIRMED : SHEET_EXPORT_OUTCOMES.CONFIRMED,
  };
}
