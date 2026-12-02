import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { FlowEngine } from '../flow-engine.service.js';
import sessionService from '../session.service.js';
import conversationExportService from '../conversationExport.service.js';

const TEST_USER = 'test-existing-session-user';
const originalExport = conversationExportService.exportFinalizedConversation;

function buildMenuFlow() {
  return {
    id: 'existing-session-flow',
    version: 'v1',
    entryNode: 'welcome',
    fallbackNode: 'fallback',
    nodes: [
      {
        id: 'welcome',
        type: 'message',
        message: '¡Hola! Bienvenido/a. Elegí una opción.',
        transitions: [
          { type: 'match', value: '1', nextNode: 'info', priority: 0 },
        ],
      },
      {
        id: 'info',
        type: 'message',
        message: 'Info de inscripciones',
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
  conversationExportService.exportFinalizedConversation = async () => ({ skipped: true });
});

afterEach(async () => {
  await sessionService.resetSession(TEST_USER);
  conversationExportService.exportFinalizedConversation = originalExport;
});

test('sesión existente con salir cierra y resetea', async () => {
  const engine = new FlowEngine();
  const flow = buildMenuFlow();
  const args = {
    userId: TEST_USER,
    flowId: flow.id,
    flowSnapshot: flow,
    conversationContext: { id: 'c-existing' },
  };
  const first = await engine.resolveIncomingMessage({ ...args, text: 'Hola' });
  assert.equal(first.currentNodeId, 'welcome');

  const cancelled = await engine.resolveIncomingMessage({ ...args, text: 'salir' });
  assert.equal(cancelled.currentNodeId, null);
  assert.match(cancelled.reply, /cerramos la conversación/i);
  assert.equal(sessionService.getSession(TEST_USER), null);
});
