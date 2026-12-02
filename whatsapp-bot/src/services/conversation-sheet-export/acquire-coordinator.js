import conversationSheetExportRepository from '../../repositories/conversation-sheet-export.repository.js';
import { SHEET_EXPORT_OUTCOMES } from '../sheet-export-outcome.js';

export function buildFailureResult(outcome, reason, extra = {}) {
  return {
    skipped: true,
    exported: false,
    outcome,
    reason,
    ...extra,
  };
}

export async function acquireCoordinatorRecord(service, input) {
  const { conversationId, tabName, idempotencyKey, workerId, finalStatus, headers } = input;
  if (!(conversationId && conversationSheetExportRepository.isEnabled())) {
    return { coordinatorRecord: null, early: null };
  }
  const acquire = await conversationSheetExportRepository.acquireCoordinator({
    conversationId,
    sheetTabName: tabName,
    idempotencyKey,
    ownerId: workerId,
  });
  if (!acquire.acquired) {
    if (acquire.reason === 'ambiguous') {
      const recovery = await service.tryRecoverAmbiguousCoordinator({
        conversationId,
        tabName,
        blockedRecord: acquire.record,
        finalStatus,
        headers,
      });
      if (recovery.recovered) {
        return {
          coordinatorRecord: null,
          early: {
            skipped: false,
            exported: true,
            outcome: SHEET_EXPORT_OUTCOMES.CONFIRMED,
            operation: 'reconcile',
            sheetRow: recovery.sheetRow,
            ambiguousRecovered: true,
          },
        };
      }
      if (recovery.conflict) {
        return { coordinatorRecord: null, early: buildFailureResult(SHEET_EXPORT_OUTCOMES.IDENTITY_CONFLICT, 'duplicate_rows') };
      }
      return { coordinatorRecord: null, early: buildFailureResult(SHEET_EXPORT_OUTCOMES.AMBIGUOUS_WRITE, 'coordinator_ambiguous') };
    }
    if (acquire.reason === 'in_progress') {
      return {
        coordinatorRecord: null,
        early: buildFailureResult(
          SHEET_EXPORT_OUTCOMES.DUPLICATE_PREVENTED,
          'export_in_progress',
          { duplicatePrevented: true },
        ),
      };
    }
    if (acquire.reason === 'already_confirmed' && acquire.record?.sheetRowNumber) {
      return { coordinatorRecord: acquire.record, early: null };
    }
    return {
      coordinatorRecord: null,
      early: buildFailureResult(
        SHEET_EXPORT_OUTCOMES.DUPLICATE_PREVENTED,
        acquire.reason,
        { duplicatePrevented: true },
      ),
    };
  }

  const owned = await conversationSheetExportRepository.markCoordinatorInProgress(
    acquire.record.id,
    workerId,
  );
  if (!owned) {
    return {
      coordinatorRecord: null,
      early: buildFailureResult(
        SHEET_EXPORT_OUTCOMES.DUPLICATE_PREVENTED,
        'coordinator_not_owned',
        { duplicatePrevented: true },
      ),
    };
  }
  return { coordinatorRecord: owned, early: null };
}
