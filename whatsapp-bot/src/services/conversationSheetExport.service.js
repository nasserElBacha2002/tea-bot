import googleSheetsService from './googleSheets.service.js';
import conversationSheetExportRepository from '../repositories/conversation-sheet-export.repository.js';
import classificationLoggingService from './conversationClassification/classificationLogging.service.js';
import { CONVERSATION_ID_COLUMN_HEADER } from './conversationSheetFormatter.service.js';
import {
  resolveSheetRowByConversationId,
  validateStoredSheetRow,
} from './sheet-row-identity.service.js';
import { SHEET_EXPORT_OUTCOMES } from './sheet-export-outcome.js';
import {
  buildIdempotencyKey,
  syncFormattedRow,
} from './conversation-sheet-export/sync-formatted-row.js';

class ConversationSheetExportService {
  async tryRecoverAmbiguousCoordinator({
    conversationId,
    tabName,
    blockedRecord,
    finalStatus,
    headers,
  }) {
    if (!blockedRecord?.id || blockedRecord.coordinatorState !== 'ambiguous') {
      return { recovered: false, reason: 'not_ambiguous' };
    }
    const { headers: sheetHeaders, dataRows } = await this._readSheetContext(tabName, headers);
    const resolved = resolveSheetRowByConversationId(sheetHeaders, dataRows, conversationId);
    if (resolved.status === 'duplicate') {
      classificationLoggingService.logSheetOperation({
        conversationId,
        sheetOperation: 'reconcile',
        success: false,
        reason: 'duplicate_conversation_id_rows',
        outcome: SHEET_EXPORT_OUTCOMES.IDENTITY_CONFLICT,
      });
      return { recovered: false, reason: 'duplicate_rows', conflict: true };
    }
    if (resolved.status !== 'unique' || !resolved.sheetRow) {
      return { recovered: false, reason: 'row_not_determined' };
    }
    const reconciled = await conversationSheetExportRepository.reconcileAmbiguousCoordinator(
      blockedRecord.id,
      {
        sheetRowNumber: resolved.sheetRow,
        exportStatus: 'reconciled',
        finalStatus,
        exportedAt: new Date(),
        lastSyncAt: new Date(),
      },
    );
    if (!reconciled) {
      return { recovered: false, reason: 'reconcile_rejected' };
    }
    return {
      recovered: true,
      sheetRow: resolved.sheetRow,
      ledger: reconciled,
    };
  }

  async findExistingExport(conversationId, tabName) {
    if (!conversationSheetExportRepository.isEnabled() || !conversationId) return null;
    return conversationSheetExportRepository.findLatestByConversationAndTab(conversationId, tabName);
  }

  async _readSheetContext(tabName, fallbackHeaders = []) {
    const values = await googleSheetsService.readTabValues(tabName);
    const headers = values[0]?.length ? values[0] : fallbackHeaders;
    const dataRows = values.slice(1);
    return { headers, dataRows };
  }

  async resolveSheetRowNumber(conversationId, headers, dataRows, existing) {
    const resolved = resolveSheetRowByConversationId(headers, dataRows, conversationId);
    if (resolved.status === 'duplicate' || resolved.status === 'missing_column') {
      return { rowNumber: null, resolved };
    }

    if (existing?.sheetRowNumber) {
      const validation = validateStoredSheetRow(
        headers,
        dataRows,
        existing.sheetRowNumber,
        conversationId,
      );
      if (validation.valid) {
        return { rowNumber: existing.sheetRowNumber, resolved: { status: 'unique', sheetRow: existing.sheetRowNumber } };
      }
    }

    const rowNumber = resolved.status === 'unique' ? resolved.sheetRow : null;
    if (rowNumber && existing?.id) {
      await conversationSheetExportRepository.updateExport(existing.id, { sheetRowNumber: rowNumber });
    }
    return { rowNumber, resolved };
  }

  async syncFormattedRow(input) {
    return syncFormattedRow(this, input);
  }
}

const conversationSheetExportService = new ConversationSheetExportService();
export default conversationSheetExportService;
export { CONVERSATION_ID_COLUMN_HEADER, SHEET_EXPORT_OUTCOMES, buildIdempotencyKey };
