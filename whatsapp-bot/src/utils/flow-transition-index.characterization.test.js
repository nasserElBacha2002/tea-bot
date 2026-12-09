import test from 'node:test';
import assert from 'node:assert/strict';
import { compileFlow } from './compile-flow.js';
import { buildNodeTransitionIndex, resolveIndexedTransition } from './flow-transition-index.js';

test('primera transición default gana en índice', () => {
  const node = {
    id: 'm',
    transitions: [
      { type: 'default', nextNode: 'a' },
      { type: 'default', nextNode: 'b' },
    ],
  };
  const index = buildNodeTransitionIndex(node);
  const r = resolveIndexedTransition(node, index, 'anything', null);
  assert.equal(r.nextNodeId, 'a');
});

test('tipo de transición desconocido se ignora en build', () => {
  const node = {
    id: 'm',
    transitions: [
      { type: 'future_type', nextNode: 'x' },
      { type: 'match', value: 'ok', nextNode: 'y' },
    ],
  };
  const index = buildNodeTransitionIndex(node);
  const r = resolveIndexedTransition(node, index, 'ok', null);
  assert.equal(r.nextNodeId, 'y');
});

test('compile y runtime comparten índice para matchAny', () => {
  const flow = {
    id: 'f',
    version: 'v1',
    entryNode: 'm',
    nodes: [{
      id: 'm',
      transitions: [{ type: 'matchAny', value: ['1', 'uno'], nextNode: 'n2' }],
    }, { id: 'n2' }],
  };
  const compiled = compileFlow(flow);
  const runtimeIndex = buildNodeTransitionIndex(flow.nodes[0]);
  const compiledIndex = compiled.transitionIndexByNodeId.get('m');
  assert.equal(compiledIndex.exact.get('1').nextNode, 'n2');
  const rt = resolveIndexedTransition(flow.nodes[0], runtimeIndex, 'uno', null);
  const cp = resolveIndexedTransition(flow.nodes[0], compiledIndex, 'uno', null);
  assert.equal(rt.nextNodeId, cp.nextNodeId);
});