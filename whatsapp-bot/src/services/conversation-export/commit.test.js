import test from 'node:test';
import assert from 'node:assert/strict';
import { handleExportException } from './commit.js';

test('handleExportException clasifica error no recuperable', async () => {
  const res = await handleExportException({
    error: new Error('boom'),
    userId: 'u1',
    finalStatus: 'completed',
    conversationId: null,
    nowIso: '2026-01-01T00:00:00.000Z',
    mutateRuntimeSession: false,
    perfContext: null,
  });
  assert.equal(res.exported, false);
  assert.equal(res.reason, 'error');
});
