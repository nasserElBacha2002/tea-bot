import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractTextFromMetaMessage,
  iterateMetaInboundMessages,
} from './meta-inbound-payload.js';

test('extractTextFromMetaMessage rechaza type no string', () => {
  assert.equal(extractTextFromMetaMessage({ type: 123, text: { body: 'hola' } }), null);
  assert.equal(extractTextFromMetaMessage({ type: { toString: () => 'text' }, text: { body: 'hola' } }), null);
});

test('extractTextFromMetaMessage cubre tipos soportados', () => {
  assert.equal(extractTextFromMetaMessage({ type: 'text', text: { body: 'hola' } }), 'hola');
  assert.equal(extractTextFromMetaMessage({ type: 'button', button: { text: 'ok' } }), 'ok');
  assert.equal(
    extractTextFromMetaMessage({
      type: 'interactive',
      interactive: { type: 'list_reply', list_reply: { title: 'opt' } },
    }),
    'opt',
  );
  assert.equal(extractTextFromMetaMessage({ type: 'audio' }), null);
});

test('iterateMetaInboundMessages ignora campos que no son messages', () => {
  const items = [...iterateMetaInboundMessages({
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ field: 'status', value: {} }] }],
  })];
  assert.deepEqual(items, []);
});

test('iterateMetaInboundMessages procesa en orden incremental', () => {
  const body = {
    object: 'whatsapp_business_account',
    entry: [{
      changes: [{
        field: 'messages',
        value: {
          messages: [
            { id: 'm1', type: 'text', text: { body: 'a' } },
            { id: 'm2', type: 'text', text: { body: 'b' } },
          ],
        },
      }],
    }],
  };
  const ids = [];
  for (const item of iterateMetaInboundMessages(body)) {
    ids.push(item.messageId);
  }
  assert.deepEqual(ids, ['m1', 'm2']);
  const bad = {
    object: 'whatsapp_business_account',
    entry: [{
      changes: [
        {
          field: 'messages',
          value: { messages: [{ id: 'ok', type: 'text', text: { body: 'x' } }] },
        },
        {
          field: 'messages',
          value: { get messages() { throw new Error('invalid change'); } },
        },
      ],
    }],
  };
  const collected = [];
  assert.throws(() => {
    for (const item of iterateMetaInboundMessages(bad)) {
      collected.push(item.messageId);
    }
  }, /invalid change/);
  assert.deepEqual(collected, ['ok']);
});