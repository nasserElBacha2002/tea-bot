import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import sessionService from '../session.service.js';
import conversationExportService from '../conversationExport.service.js';
import conversationTracker from '../conversationTracker.service.js';
import { processFlowNode } from './process-node.js';

const original = {
  updateSession: sessionService.updateSession,
  resetSession: sessionService.resetSession,
  getSession: sessionService.getSession,
  exportFinalizedConversation: conversationExportService.exportFinalizedConversation,
  buildNodeVisitPatch: conversationTracker.buildNodeVisitPatch,
};

afterEach(() => {
  sessionService.updateSession = original.updateSession;
  sessionService.resetSession = original.resetSession;
  sessionService.getSession = original.getSession;
  conversationExportService.exportFinalizedConversation = original.exportFinalizedConversation;
  conversationTracker.buildNodeVisitPatch = original.buildNodeVisitPatch;
});

function stubSession() {
  const resets = [];
  const patches = [];
  sessionService.updateSession = async (_userId, patch) => {
    patches.push(patch);
  };
  sessionService.resetSession = async (userId) => {
    resets.push(userId);
  };
  sessionService.getSession = () => ({ currentNode: 'n1', variables: {} });
  conversationTracker.buildNodeVisitPatch = () => ({});
  conversationExportService.exportFinalizedConversation = async () => ({ skipped: true });
  return { resets, patches };
}

test('processFlowNode sin nodo resetea sesión', async () => {
  const { resets } = stubSession();
  const result = await processFlowNode({}, {
    userId: 'u-missing',
    node: null,
    compiled: {},
    flow: { id: 'flow-1' },
  });
  assert.equal(result.currentNodeId, null);
  assert.match(result.reply, /empezar de nuevo/);
  assert.deepEqual(resets, ['u-missing']);
});

test('processFlowNode captura input en variable y responde mensaje', async () => {
  const { patches } = stubSession();
  const result = await processFlowNode({
    _isInformationalResolutionNode: () => false,
  }, {
    userId: 'u-cap',
    node: { id: 'cap1', type: 'capture', variableName: 'nombre', message: 'gracias' },
    compiled: {},
    flow: { id: 'flow-1', version: 'v1' },
    lastInput: 'Ana',
    variables: {},
  });
  assert.equal(result.reply, 'gracias');
  assert.equal(result.variables.nombre, 'Ana');
  assert.equal(patches[0].currentNode, 'cap1');
});
