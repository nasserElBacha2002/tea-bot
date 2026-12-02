import test from 'node:test';
import assert from 'node:assert/strict';
import googleSheetsService from '../googleSheets.service.js';
import conversationSheetExportRepository from '../../repositories/conversation-sheet-export.repository.js';
import { applySheetAppend } from './apply-append.js';

test('applySheetAppend confirma fila desde updatedRange', async () => {
  const prevAppend = googleSheetsService.appendConversationRow;
  const prevEnabled = conversationSheetExportRepository.isEnabled;
  googleSheetsService.appendConversationRow = async () => ({ updatedRange: 'Tab!A12:Z12' });
  conversationSheetExportRepository.isEnabled = () => false;
  const res = await applySheetAppend({}, {
    conversationId: 'c1',
    finalStatus: 'completed',
    headers: ['a'],
    row: ['1'],
    sheetHeaders: ['a'],
    escalation: false,
    coordinatorRecord: null,
    workerId: 'w',
  });
  googleSheetsService.appendConversationRow = prevAppend;
  conversationSheetExportRepository.isEnabled = prevEnabled;
  assert.equal(res.operation, 'append');
  assert.equal(res.sheetRow, 12);
  assert.equal(res.exported, true);
});
