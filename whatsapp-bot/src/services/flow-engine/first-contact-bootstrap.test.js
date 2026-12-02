import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { FlowEngine } from '../flow-engine.service.js';
import sessionService from '../session.service.js';

const TEST_USER = 'test-bootstrap-user';

function buildMenuFlow() {
  return {
    id: 'bootstrap-flow',
    version: 'v1',
    entryNode: 'welcome',
    fallbackNode: 'fallback',
    nodes: [
      {
        id: 'welcome',
        type: 'message',
        message: '¡Hola! Bienvenido/a a Tea y Deportea.',
        transitions: [],
      },
      {
        id: 'fallback',
        type: 'message',
        message: 'No pude entender tu respuesta.',
        transitions: [],
      },
    ],
  };
}

beforeEach(async () => {
  await sessionService.resetSession(TEST_USER);
});

afterEach(async () => {
  await sessionService.resetSession(TEST_USER);
});

test('primer contacto crea sesión en el nodo de entrada', async () => {
  const engine = new FlowEngine();
  const flow = buildMenuFlow();
  const result = await engine.resolveIncomingMessage({
    userId: TEST_USER,
    text: 'Hola',
    flowId: flow.id,
    flowSnapshot: flow,
    conversationContext: { id: 'c-boot' },
  });
  assert.equal(result.currentNodeId, 'welcome');
  assert.match(result.reply, /Bienvenido/i);
  assert.ok(sessionService.getSession(TEST_USER));
});
