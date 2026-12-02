import { config } from '../../config.js';
import googleSheetsService from '../googleSheets.service.js';
import conversationSheetExportRepository from '../../repositories/conversation-sheet-export.repository.js';
import classificationLoggingService from '../conversationClassification/classificationLogging.service.js';
import classificationMetricsService from '../conversationClassification/classificationMetrics.service.js';
import { CONVERSATION_ID_COLUMN_HEADER, MANAGED_SHEET_COLUMN_HEADERS } from '../conversationSheetFormatter.service.js';
import { SHEET_EXPORT_OUTCOMES } from '../sheet-export-outcome.js';
import { buildFailureResult } from './acquire-coordinator.js';

export function buildManagedUpdates(headers, row) {
  const updates = {};
  for (const header of MANAGED_SHEET_COLUMN_HEADERS) {
    const idx = headers.indexOf(header);
    if (idx < 0 || idx >= row.length) continue;
    updates[header] = row[idx];
  }
  if (headers.includes(CONVERSATION_ID_COLUMN_HEADER)) {
    const cidIdx = headers.indexOf(CONVERSATION_ID_COLUMN_HEADER);
    if (cidIdx >= 0 && cidIdx < row.length) {
      updates[CONVERSATION_ID_COLUMN_HEADER] = row[cidIdx];
    }
  }
  return updates;
}

export async function applySheetUpdate(input) {
  const { conversationId, finalStatus, headers, row, tabName, sheetHeaders, decision, escalation, coordinatorRecord, workerId } = input;
  const managed = buildManagedUpdates(headers, row);
  const res = await googleSheetsService.updateManagedCells(
    tabName,
    sheetHeaders,
    decision.sheetRow,
    managed,
  );
  if (res.skipped) {
    if (coordinatorRecord?.id) {
      await conversationSheetExportRepository.releaseCoordinator(coordinatorRecord.id, workerId);
    }
    return buildFailureResult(SHEET_EXPORT_OUTCOMES.RECOVERABLE_ERROR, res.reason);
  }
  if (conversationSheetExportRepository.isEnabled() && conversationId && coordinatorRecord?.id) {
    const confirmed = await conversationSheetExportRepository.confirmCoordinator(coordinatorRecord.id, {
      sheetRowNumber: decision.sheetRow,
      exportStatus: 'updated',
      finalStatus,
      exportedAt: new Date(),
      lastSyncAt: new Date(),
    }, workerId);
    if (!confirmed) {
      return buildFailureResult(SHEET_EXPORT_OUTCOMES.DUPLICATE_PREVENTED, 'coordinator_confirm_rejected');
    }
  }
  const outcome = escalation
    ? SHEET_EXPORT_OUTCOMES.ESCALATION_CONFIRMED
    : SHEET_EXPORT_OUTCOMES.CONFIRMED;
  classificationMetricsService.recordSheetOperation('update');
  classificationLoggingService.logSheetOperation({
    conversationId,
    sheetOperation: 'update',
    sheetRow: decision.sheetRow,
    success: true,
    outcome,
  });
  return { skipped: false, exported: true, operation: 'update', sheetRow: decision.sheetRow, outcome };
}

export function sheetUpdateEnabled() {
  return config.conversationClassificationSheetUpdateEnabled;
}
