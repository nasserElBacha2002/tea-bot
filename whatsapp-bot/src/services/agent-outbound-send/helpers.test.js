import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashAgentSendPayload,
  maxOutboundBatchSize,
  normalizeClientRequestId,
} from './helpers.js';

test('normalizeClientRequestId recorta y valida longitud', () => {
  assert.equal(normalizeClientRequestId('  abc  '), 'abc');
  assert.equal(normalizeClientRequestId(''), null);
  assert.equal(normalizeClientRequestId('x'.repeat(81)), null);
});

test('hashAgentSendPayload es estable', () => {
  const a = hashAgentSendPayload({ body: 'hola', attachmentSha256: 'deadbeef' });
  const b = hashAgentSendPayload({ body: 'hola', attachmentSha256: 'deadbeef' });
  assert.equal(a, b);
  assert.notEqual(a, hashAgentSendPayload({ body: 'hola' }));
});

test('maxOutboundBatchSize respeta techo', () => {
  const size = maxOutboundBatchSize();
  assert.ok(size >= 1 && size <= 5);
});