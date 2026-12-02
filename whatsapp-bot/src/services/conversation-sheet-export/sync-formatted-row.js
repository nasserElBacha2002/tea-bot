import { config } from '../../config.js';
import googleSheetsService from '../googleSheets.service.js';
import conversationSheetExportRepository from '../../repositories/conversation-sheet-export.repository.js';
import classificationLoggingService from '../conversationClassification/classificationLogging.service.js';
import { validateStoredSheetRow } from '../sheet-row-identity.service.js';
import { decideSheetExportAction, findDuplicateHeaders } from '../conversation-sheet-export.logic.js';
import { SHEET_EXPORT_OUTCOMES } from '../sheet-export-outcome.js';
import { buildUniqueAcquisitionId } from '../../utils/sheet-worker-id.js';
import { acquireCoordinatorRecord, buildFailureResult } from './acquire-coordinator.js';
import { applySheetUpdate, sheetUpdateEnabled } from './apply-update.js';
import { applySheetAppend } from './apply-append.js';

function buildIdempotencyKey(conversationId, finalStatus, escalation = false) {
  if (!conversationId) return `session:${finalStatus}:${Date.now()}`;
  if (escalation) return `conversation:${conversationId}:escalation:${finalStatus}`;
  return `conversation:${conversationId}:primary`;
}

async function abortDecision(conversationId, decision, coordinatorRecord, workerId) {
  if (coordinatorRecord?.id) {
    await conversationSheetExportRepository.releaseCoordinator(coordinatorRecord.id, workerId);
  }
  classificationLoggingService.logSheetOperation({
    conversationId,
    sheetOperation: decision.action,
    success: false,
    reason: decision.reason,
    outcome: decision.outcome,
  });
  return buildFailureResult(decision.outcome, decision.reason, {
    operation: decision.action,
    duplicatePrevented: decision.outcome === SHEET_EXPORT_OUTCOMES.DUPLICATE_PREVENTED,
  });
}

export async function syncFormattedRow(service, input) {
  const {
    conversationId,
    finalStatus,
    headers,
    row,
    escalation = false,
    workerId = buildUniqueAcquisitionId('sheet-export'),
  } = input;
  const tabName = config.googleSheetsTabName;
  const idempotencyKey = buildIdempotencyKey(conversationId, finalStatus, escalation);

  if (!googleSheetsService.isEnabled()) {
    return buildFailureResult(SHEET_EXPORT_OUTCOMES.INTENTIONALLY_DISABLED, 'disabled');
  }
  if (!googleSheetsService.hasRequiredConfig()) {
    return buildFailureResult(SHEET_EXPORT_OUTCOMES.RECOVERABLE_ERROR, 'missing_config');
  }

  const acquired = await acquireCoordinatorRecord(service, {
    conversationId, tabName, idempotencyKey, workerId, finalStatus, headers,
  });
  if (acquired.early) return acquired.early;
  const coordinatorRecord = acquired.coordinatorRecord;

  const existing = coordinatorRecord
    || (conversationId ? await service.findExistingExport(conversationId, tabName) : null);

  const { headers: sheetHeaders, dataRows } = await service._readSheetContext(tabName, headers);
  const duplicateHeaders = findDuplicateHeaders(sheetHeaders);
  if (duplicateHeaders.length > 0) {
    if (coordinatorRecord?.id) {
      await conversationSheetExportRepository.releaseCoordinator(coordinatorRecord.id, workerId);
    }
    return buildFailureResult(
      SHEET_EXPORT_OUTCOMES.IDENTITY_CONFLICT,
      'duplicate_headers',
      { duplicateHeaders },
    );
  }
  const { rowNumber, resolved } = await service.resolveSheetRowNumber(
    conversationId,
    sheetHeaders,
    dataRows,
    existing,
  );

  const storedValidation = existing?.sheetRowNumber
    ? validateStoredSheetRow(sheetHeaders, dataRows, existing.sheetRowNumber, conversationId)
    : { valid: false };
  const decision = decideSheetExportAction({
    resolved,
    existingLedger: existing,
    escalation,
    updateEnabled: sheetUpdateEnabled(),
    storedRowValid: storedValidation.valid,
    storedRowNumber: existing?.sheetRowNumber || rowNumber || null,
  });

  if (decision.action === 'abort' || decision.action === 'skip') {
    return abortDecision(conversationId, decision, coordinatorRecord, workerId);
  }
  if (decision.action === 'update') {
    return applySheetUpdate({
      conversationId, finalStatus, headers, row, tabName, sheetHeaders, decision, escalation, coordinatorRecord, workerId,
    });
  }
  return applySheetAppend(service, {
    conversationId, finalStatus, headers, row, tabName, sheetHeaders, escalation, coordinatorRecord, workerId,
  });
}

export { buildIdempotencyKey };
