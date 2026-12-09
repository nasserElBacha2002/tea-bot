import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { FlowEngine } from '../flow-engine.service.js';
import { resolveGlobalCommand } from './global-command-resolver.js';
import conversationExportService from '../conversationExport.service.js';
import { compileFlow } from '../../utils/compile-flow.js';
import { COLLECT_EMAIL_NODE_ID, WELCOME_NODE_ID } from '../../constants/contact-email-flow.js';

const flow = {
  id: 'f1',
  version: 'v1',
  entryNode: 'welcome',
  nodes: [
    { id: 'welcome', type: 'message', message: 'Bienvenido' },
    { id: 'collect_email', type: 'message', message: 'email?' },
    { id: 'human_handoff', type: 'end', message: 'humano', isTerminal: true, terminalReason: 'human_handoff' },
  ],
};

const originals = {
  exportFinalizedConversation: conversationExportService.exportFinalizedConversation,
};

afterEach(() => {
  conversationExportService.exportFinalizedConversation = originals.exportFinalizedConversation;
});

test('resolveGlobalCommand rechaza discriminador no string', async () => {
  const engine = new FlowEngine();
  assert.equal(await resolveGlobalCommand(engine, { globalCommand: null }), null);
  assert.equal(await resolveGlobalCommand(engine, { globalCommand: ['menu'] }), null);
});

test('_resolveGlobalCommand menu sin email va a entryNode', async () => {
  const engine = new FlowEngine();
  const compiled = compileFlow(flow);
  const calls = [];
  engine.processNode = async (...args) => {
    calls.push(args[1]?.id);
    return { reply: 'menu', currentNodeId: args[1]?.id, variables: {} };
  };
  const result = await engine._resolveGlobalCommand({
    globalCommand: 'menu',
    userId: 'u1',
    flow,
    compiled,
    session: { currentNode: 'x', variables: {} },
    flowMode: 'published',
    hasStoredEmail: false,
  });
  assert.equal(calls[0], 'welcome');
  assert.equal(result.reply, 'menu');
});

test('_resolveGlobalCommand menu bloqueado en captura email', async () => {
  const engine = new FlowEngine();
  const compiled = compileFlow(flow);
  const result = await engine._resolveGlobalCommand({
    globalCommand: 'menu',
    userId: 'u1',
    flow,
    compiled,
    session: { currentNode: COLLECT_EMAIL_NODE_ID, variables: {} },
    flowMode: 'published',
    hasStoredEmail: false,
  });
  assert.equal(result.currentNodeId, COLLECT_EMAIL_NODE_ID);
  assert.match(result.reply, /email/);
});

test('_resolveGlobalCommand menu con email va a welcome', async () => {
  const engine = new FlowEngine();
  const compiled = compileFlow(flow);
  engine.processNode = async (_u, node) => ({
    reply: node.message,
    currentNodeId: node.id,
    variables: {},
  });
  const result = await engine._resolveGlobalCommand({
    globalCommand: 'menu',
    userId: 'u1',
    flow,
    compiled,
    session: { currentNode: 'x', variables: {} },
    flowMode: 'published',
    hasStoredEmail: true,
  });
  assert.equal(result.currentNodeId, WELCOME_NODE_ID);
});

test('_resolveGlobalCommand back usa historial o entry', async () => {
  const engine = new FlowEngine();
  const compiled = compileFlow(flow);
  engine.processNode = async (_u, node) => ({
    reply: node.message,
    currentNodeId: node.id,
    variables: {},
  });
  const back = await engine._resolveGlobalCommand({
    globalCommand: 'back',
    userId: 'u1',
    flow,
    compiled,
    session: { currentNode: 'x', variables: {}, history: ['welcome'] },
    flowMode: 'published',
  });
  assert.equal(back.currentNodeId, 'welcome');
});

test('_resolveGlobalCommand human con nodo en flujo', async () => {
  const engine = new FlowEngine();
  const compiled = compileFlow(flow);
  engine.processNode = async (_u, node) => ({
    reply: node.message,
    currentNodeId: node.id,
    requiresHuman: true,
    variables: {},
  });
  const result = await engine._resolveGlobalCommand({
    globalCommand: 'human',
    userId: 'u1',
    flow,
    compiled,
    session: { currentNode: 'welcome', variables: {} },
    flowMode: 'published',
  });
  assert.equal(result.currentNodeId, 'human_handoff');
});

test('_resolveGlobalCommand human sin nodo exporta fallback', async () => {
  const engine = new FlowEngine();
  const tinyFlow = { ...flow, nodes: [{ id: 'welcome', type: 'message', message: 'h' }] };
  const compiled = compileFlow(tinyFlow);
  const exports = [];
  conversationExportService.exportFinalizedConversation = async (...args) => {
    exports.push(args);
    return {};
  };
  const result = await engine._resolveGlobalCommand({
    globalCommand: 'human',
    userId: 'u1',
    flow: tinyFlow,
    compiled,
    session: { currentNode: 'welcome', variables: {} },
    flowMode: 'published',
  });
  assert.equal(exports.length, 1);
  assert.equal(result.currentNodeId, 'human_handoff');
  assert.equal(result.requiresHuman, true);
});