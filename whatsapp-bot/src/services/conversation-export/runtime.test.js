import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HUMAN_ESCALATION_STATUSES,
  resolveExportIdentity,
  skipIfAlreadyExported,
} from './runtime.js';

test('HUMAN_ESCALATION_STATUSES cubre handoff', () => {
  assert.equal(HUMAN_ESCALATION_STATUSES.has('human_handoff'), true);
  assert.equal(HUMAN_ESCALATION_STATUSES.has('completed'), false);
});

test('skipIfAlreadyExported permite retry tras error', async () => {
  const skip = await skipIfAlreadyExported({
    historicalExport: false,
    runtimeSession: { exportedAt: '2026-01-01', exportErrorAt: '2026-01-02' },
    conversation: { id: 'c1' },
    finalStatus: 'completed',
  });
  assert.equal(skip.result, null);
  assert.equal(skip.alreadyExported, true);
});

test('resolveExportIdentity rechaza conversationId sin fila', async () => {
  const identity = await resolveExportIdentity(
    { _resolveConversationForSession: async () => null },
    'user-1',
    { conversationId: 'missing' },
    {},
    null,
  );
  assert.equal(identity.rejected.reason, 'identity_rejected');
});
