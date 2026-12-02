import test from 'node:test';
import assert from 'node:assert/strict';
import googleSheetsService from '../googleSheets.service.js';
import { syncFormattedRow } from './sync-formatted-row.js';

test('syncFormattedRow corta si sheets está deshabilitado', async () => {
  const prev = googleSheetsService.isEnabled;
  googleSheetsService.isEnabled = () => false;
  const res = await syncFormattedRow({}, {
    conversationId: 'c1',
    finalStatus: 'completed',
    headers: [],
    row: [],
  });
  googleSheetsService.isEnabled = prev;
  assert.equal(res.skipped, true);
  assert.equal(res.reason, 'disabled');
});
