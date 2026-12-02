import test from 'node:test';
import assert from 'node:assert/strict';
import sessionService from '../session.service.js';
import { runExportFinalizedConversation } from './finalize.js';

test('runExportFinalizedConversation sin sesión no exporta', async () => {
  const res = await runExportFinalizedConversation(
    { _resolveConversationForSession: async () => null },
    'missing-user',
    'completed',
  );
  assert.equal(res.exported, false);
  assert.equal(res.reason, 'no_session');
  assert.equal(sessionService.getSession('missing-user'), null);
});
