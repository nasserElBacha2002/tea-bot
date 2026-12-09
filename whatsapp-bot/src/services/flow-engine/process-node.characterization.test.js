import test, { afterEach } from 'node:test';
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
  const patches = [];
  const resets = [];
  const exports = [];
  sessionService.updateSession = async (_u, patch) => { patches.push(patch); };
  sessionService.resetSession = async (u) => { resets.push(u); };
  sessionService.getSession = () => ({ currentNode: 'n1', variables: {} });
  conversationTracker.buildNodeVisitPatch = () => ({});
  conversationExportService.exportFinalizedConversation = async (...args) => {
    exports.push(args);
    return {};
  };
  return { patches, resets, exports };
}

test('tipo desconocido se comporta message-like con reply del nodo', async () => {
  const { resets } = stubSession();
  const result = await processFlowNode({ _isInformationalResolutionNode: () => false }, {
    userId: 'u-unk',
    node: { id: 'custom', type: 'future_widget', message: 'Sigo acá' },
    compiled: {},
    flow: { id: 'flow-1', version: 'v1' },
  });
  assert.equal(result.reply, 'Sigo acá');
  assert.equal(result.currentNodeId, 'custom');
  assert.deepEqual(resets, []);
});

test('redirect válido delega al destino', async () => {
  stubSession();
  const engine = {
    _getNode: (_c, _f, id) => (id === 'dest' ? { id: 'dest', type: 'message', message: 'destino' } : null),
    processNode: async () => ({ reply: 'delegado', currentNodeId: 'dest' }),
    _isInformationalResolutionNode: () => false,
  };
  const result = await processFlowNode(engine, {
    userId: 'u-red',
    node: { id: 'r1', type: 'redirect', nextNode: 'dest' },
    compiled: {},
    flow: { id: 'f', version: 'v1' },
  });
  assert.equal(result.reply, 'delegado');
});

test('redirect inválido resetea y devuelve missingNodeResult', async () => {
  const { resets } = stubSession();
  const engine = {
    _getNode: () => null,
    processNode: async () => ({}),
    _isInformationalResolutionNode: () => false,
  };
  const result = await processFlowNode(engine, {
    userId: 'u-bad',
    node: { id: 'r1', type: 'redirect', nextNode: 'missing' },
    compiled: {},
    flow: { id: 'f', version: 'v1' },
  });
  assert.equal(result.currentNodeId, null);
  assert.deepEqual(resets, ['u-bad']);
});

test('terminal human_handoff exporta sin reset cuando no es type end', async () => {
  const { resets, exports } = stubSession();
  const result = await processFlowNode({ _isInformationalResolutionNode: () => false }, {
    userId: 'u-h',
    node: {
      id: 'hh',
      type: 'message',
      message: 'derivamos',
      isTerminal: true,
      terminalReason: 'human_handoff',
    },
    compiled: {},
    flow: { id: 'f', version: 'v1' },
  });
  assert.equal(result.requiresHuman, true);
  assert.equal(exports[0][1], 'human_handoff');
  assert.deepEqual(resets, []);
});

test('type end con human_handoff resetea sesión (contrato actual)', async () => {
  const { resets } = stubSession();
  await processFlowNode({ _isInformationalResolutionNode: () => false }, {
    userId: 'u-h-end',
    node: {
      id: 'hh',
      type: 'end',
      message: 'derivamos',
      isTerminal: true,
      terminalReason: 'human_handoff',
    },
    compiled: {},
    flow: { id: 'f', version: 'v1' },
  });
  assert.deepEqual(resets, ['u-h-end']);
});

test('end normal exporta y resetea sesión', async () => {
  const { resets, exports } = stubSession();
  await processFlowNode({ _isInformationalResolutionNode: () => false }, {
    userId: 'u-end',
    node: { id: 'e1', type: 'end', message: 'chau' },
    compiled: {},
    flow: { id: 'f', version: 'v1' },
  });
  assert.equal(exports[0][1], 'completed');
  assert.deepEqual(resets, ['u-end']);
});