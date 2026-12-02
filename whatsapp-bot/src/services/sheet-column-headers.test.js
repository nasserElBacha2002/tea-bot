import test from 'node:test';
import assert from 'node:assert/strict';
import { CONVERSATION_ID_COLUMN_HEADER } from './sheet-column-headers.js';
import { CONVERSATION_ID_COLUMN_HEADER as fromFormatter } from './conversationSheetFormatter.service.js';

test('el encabezado de Conversation ID es estable y se reexporta desde el formatter', () => {
  assert.equal(CONVERSATION_ID_COLUMN_HEADER, 'Conversation ID');
  assert.equal(fromFormatter, CONVERSATION_ID_COLUMN_HEADER);
});
