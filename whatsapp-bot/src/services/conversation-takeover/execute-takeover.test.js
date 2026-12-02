import test from 'node:test';
import assert from 'node:assert/strict';
import { executeTakeoverTransaction } from './execute-takeover.js';

test('executeTakeoverTransaction 404 si no hay conversación', async () => {
  const service = {
    conversationRepo: { findByIdForUpdate: async () => null },
  };
  await assert.rejects(
    () => executeTakeoverTransaction(service, {
      transaction: {},
      conversationId: 'missing',
      actor: { agentId: 'a1', role: 'admin' },
      clientRequestId: null,
      requestHash: null,
    }),
    (err) => err.code === 'NOT_FOUND',
  );
});
