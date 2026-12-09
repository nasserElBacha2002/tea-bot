import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { FlowEngine } from '../flow-engine.service.js';
import flowDocumentService from '../flow-document.service.js';
import compositeFlowLoader from '../../loaders/composite-flow-loader.js';
import flowLoader from '../../utils/flow-loader.js';
import { compileFlow } from '../../utils/compile-flow.js';

const sampleFlow = {
  id: 'main-menu',
  version: 'v1',
  entryNode: 'a',
  nodes: [{ id: 'a', type: 'message', message: 'hola' }],
};

const originals = {
  getDraft: flowDocumentService.getDraft?.bind(flowDocumentService),
  loadActivePublished: compositeFlowLoader.loadActivePublished?.bind(compositeFlowLoader),
  getFlow: flowLoader.getFlow.bind(flowLoader),
  hasFlow: flowLoader.hasFlow.bind(flowLoader),
  getCompiledFlow: flowLoader.getCompiledFlow.bind(flowLoader),
};

afterEach(() => {
  if (originals.getDraft) flowDocumentService.getDraft = originals.getDraft;
  compositeFlowLoader.loadActivePublished = originals.loadActivePublished;
  flowLoader.getFlow = originals.getFlow;
  flowLoader.hasFlow = originals.hasFlow;
  flowLoader.getCompiledFlow = originals.getCompiledFlow;
});

test('getFlow: simulatorFlowOverride en sesión', async () => {
  const engine = new FlowEngine();
  const override = { ...sampleFlow, id: 'sim-flow' };
  const result = await engine.getFlow('main-menu', 'published', {
    simulatorFlowOverride: override,
  });
  assert.equal(result.flow.id, 'sim-flow');
  assert.ok(result.compiled.nodesById.has('a'));
});

test('getFlow: modo draft desde repositorio', async () => {
  const engine = new FlowEngine();
  flowDocumentService.getDraft = async (id) => (id === 'main-menu' ? sampleFlow : null);
  const result = await engine.getFlow('main-menu', 'draft');
  assert.equal(result.flow.version, 'v1');
  assert.ok(result.compiled);
});

test('getFlow: draft inexistente lanza error', async () => {
  const engine = new FlowEngine();
  flowDocumentService.getDraft = async () => null;
  await assert.rejects(() => engine.getFlow('x', 'draft'), /no encontrado/);
});

test('getFlow: published desde loader cache', async () => {
  const engine = new FlowEngine();
  const compiled = compileFlow(sampleFlow);
  flowLoader.getFlow = async () => sampleFlow;
  flowLoader.hasFlow = () => true;
  flowLoader.getCompiledFlow = () => compiled;
  const result = await engine.getFlow('main-menu', 'published');
  assert.equal(result.flow.id, 'main-menu');
  assert.equal(result.compiled, compiled);
});

test('getFlow: fallback composite cuando loader vacío', async () => {
  const engine = new FlowEngine();
  flowLoader.getFlow = async () => null;
  flowLoader.hasFlow = () => false;
  flowLoader.getCompiledFlow = () => null;
  compositeFlowLoader.loadActivePublished = async () => ({
    flow: sampleFlow,
    source: { storage: 'db' },
  });
  const result = await engine.getFlow('main-menu', 'published');
  assert.equal(result.flow.entryNode, 'a');
});

test('getFlow: published inexistente tras fallback lanza', async () => {
  const engine = new FlowEngine();
  flowLoader.getFlow = async () => null;
  compositeFlowLoader.loadActivePublished = async () => null;
  await assert.rejects(() => engine.getFlow('missing', 'published'), /no encontrado/);
});

test('getFlow: published sin compiled cache recompila', async () => {
  const engine = new FlowEngine();
  flowLoader.getFlow = async () => sampleFlow;
  flowLoader.hasFlow = () => false;
  flowLoader.getCompiledFlow = () => null;
  const result = await engine.getFlow('main-menu', 'published');
  assert.ok(result.compiled.nodesById.get('a'));
});