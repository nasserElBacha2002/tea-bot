import test from 'node:test';
import assert from 'node:assert/strict';
import googleSheetsService from '../googleSheets.service.js';
import conversationSheetExportRepository from '../../repositories/conversation-sheet-export.repository.js';
import { syncHumanSheetRow } from './format.js';

test('syncHumanSheetRow usa append cuando no hay coordinador', async () => {
  const prevEnabled = conversationSheetExportRepository.isEnabled;
  const prevAppend = googleSheetsService.appendConversationRow;
  conversationSheetExportRepository.isEnabled = () => false;
  googleSheetsService.appendConversationRow = async (row, opts) => ({ row, opts, appended: true });
  const res = await syncHumanSheetRow({
    conversationId: null,
    finalStatus: 'completed',
    formatted: { headers: ['a'], row: ['1'] },
    canEscalateAfterExport: false,
  });
  conversationSheetExportRepository.isEnabled = prevEnabled;
  googleSheetsService.appendConversationRow = prevAppend;
  assert.equal(res.appended, true);
});
