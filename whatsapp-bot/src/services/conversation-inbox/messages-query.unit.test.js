import test from 'node:test';
import assert from 'node:assert/strict';
import {
  optionalMessageId,
  parseConversationMessagesQuery,
  wantsTailLoad,
} from './messages-query.js';

test('parseConversationMessagesQuery rechaza anclas combinadas', () => {
  assert.throws(
    () => parseConversationMessagesQuery({
      aroundMessageId: '11111111-1111-4111-8111-111111111111',
      beforeMessageId: '22222222-2222-4222-8222-222222222222',
    }),
    (err) => err.code === 'VALIDATION',
  );
});

test('parseConversationMessagesQuery rechaza tail con ancla', () => {
  assert.throws(
    () => parseConversationMessagesQuery({
      tail: '1',
      aroundMessageId: '22222222-2222-4222-8222-222222222222',
    }),
    (err) => err.code === 'VALIDATION',
  );
});

test('optionalMessageId rechaza uuid inválido', () => {
  assert.throws(() => optionalMessageId('not-a-uuid'), (err) => err.code === 'VALIDATION');
});

test('wantsTailLoad detecta modos tail', () => {
  assert.equal(wantsTailLoad({ tail: 'true' }), true);
  assert.equal(wantsTailLoad({ mode: 'tail' }), true);
  assert.equal(wantsTailLoad({}), false);
});