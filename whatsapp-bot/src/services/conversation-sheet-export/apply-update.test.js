import test from 'node:test';
import assert from 'node:assert/strict';
import { buildManagedUpdates } from './apply-update.js';
import { CONVERSATION_ID_COLUMN_HEADER, MANAGED_SHEET_COLUMN_HEADERS } from '../conversationSheetFormatter.service.js';

test('buildManagedUpdates copia columnas administradas', () => {
  const header = MANAGED_SHEET_COLUMN_HEADERS[0];
  const headers = [header, CONVERSATION_ID_COLUMN_HEADER];
  const updates = buildManagedUpdates(headers, ['valor', 'cid-1']);
  assert.equal(updates[header], 'valor');
  assert.equal(updates[CONVERSATION_ID_COLUMN_HEADER], 'cid-1');
});
