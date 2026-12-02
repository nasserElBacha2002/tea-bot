import test from 'node:test';
import assert from 'node:assert/strict';
import { executeReassignTransaction } from './execute-reassign.js';

test('executeReassignTransaction 404 si no hay conversación', async () => {
  const service = {
    conversationRepo: { findByIdForUpdate: async () => null },
  };
  await assert.rejects(
    () => executeReassignTransaction(service, {
      transaction: {},
      conversationId: 'missing',
      actor: { agentId: 'a1' },
      targetAgentId: 'a2',
      targetUsername: 'otro',
      reason: 'cobertura',
      correlationId: 'corr',
    }),
    (err) => err.code === 'NOT_FOUND',
  );
});
