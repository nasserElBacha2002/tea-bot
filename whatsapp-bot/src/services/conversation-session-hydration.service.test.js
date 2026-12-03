import test from 'node:test';
import assert from 'node:assert/strict';
import sessionService from './session.service.js';
import { hydrateRuntimeSessionIfNeeded } from './conversation-session-hydration.service.js';

test('la hidratación conserva el estado persistido y usa el nodo de la conversación como respaldo', async (t) => {
  const userId = 'test:session-hydration:resume';
  t.after(() => sessionService.resetSession(userId));
  const hydrated = await hydrateRuntimeSessionIfNeeded(userId, {
    flowId: 'flow-test',
    flowVersion: 'v1',
    currentNodeKey: null,
    variablesJson: { count: 2 },
    historyJson: { legacy: 'invalid' },
    trackingJson: { visitedNodes: ['intro'] },
  }, { provider: 'twilio', rawPayload: {} }, {
    id: 'CONV-TEST',
    currentNodeKey: 'return-node',
  });

  assert.equal(hydrated.currentNode, 'return-node');
  assert.equal(hydrated.conversationId, 'conv-test');
  assert.deepEqual(hydrated.history, []);
  assert.deepEqual(hydrated.variables, { count: 2 });
  assert.deepEqual(hydrated.visitedNodes, ['intro']);
});
