import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReentrySnapshot,
  classifyReentryInput,
  decideResumeCompatibility,
  pickResumeNode,
  resolveReentryPolicy,
  noteReentryColumn,
} from './conversation-reentry-policy.js';

const GOLDEN_CAPTURED_AT = '2026-01-15T12:00:00.000Z';

test('buildReentrySnapshot golden con fuentes completas', () => {
  const snapshot = buildReentrySnapshot({
    capturedAt: GOLDEN_CAPTURED_AT,
    conversation: { currentFlowId: 'conv-flow', currentFlowVersion: 'v11' },
    openSession: {
      id: 'sess-9',
      flowId: 'open-flow',
      flowVersion: 'v10',
      currentNodeKey: 'human_handoff',
      variablesJson: { a: 1 },
      historyJson: ['welcome', 'n1'],
      trackingJson: {
        answers: { q: 'x' },
        visitedNodes: ['welcome'],
        transitionTrail: [{ from: 'welcome', to: 'n1' }],
      },
    },
    memorySession: {
      flowId: 'mem-flow',
      flowVersion: 'v9',
      currentNode: 'fallback_global',
      variables: { b: 2 },
      history: ['old'],
      visitedNodes: ['welcome', 'safe_node'],
      transitionTrail: [{ from: 'x', to: 'safe_node' }],
      answers: { z: 1 },
    },
  });
  assert.deepEqual(snapshot, {
    v: 1,
    status: 'pending',
    flowId: 'mem-flow',
    flowVersion: 'v9',
    resumeNodeKey: 'safe_node',
    variables: { b: 2 },
    history: ['old'],
    tracking: {
      answers: { z: 1 },
      visitedNodes: ['welcome', 'safe_node'],
      transitionTrail: [{ from: 'x', to: 'safe_node' }],
    },
    sourceSessionId: 'sess-9',
    capturedAt: GOLDEN_CAPTURED_AT,
  });
});

test('buildReentrySnapshot con entradas vacías', () => {
  const snapshot = buildReentrySnapshot({ capturedAt: GOLDEN_CAPTURED_AT });
  assert.equal(snapshot.flowId, null);
  assert.deepEqual(snapshot.variables, {});
  assert.deepEqual(snapshot.history, []);
  assert.deepEqual(snapshot.tracking.visitedNodes, []);
});

test('pickResumeNode prioriza transitionTrail seguro en memoria', () => {
  const node = pickResumeNode(
    { transitionTrail: [{ from: 'human_handoff', to: 'bad' }, { to: 'resume_a' }] },
    { currentNodeKey: 'resume_b' },
  );
  assert.equal(node, 'resume_a');
});

test('decideResumeCompatibility misma versión restaura', () => {
  const published = { id: 'n1', message: 'hola', transitions: [] };
  const r = decideResumeCompatibility({
    snapshotVersion: 'v11',
    publishedVersion: '11',
    publishedNode: published,
    historicalLoaded: true,
    historicalNode: published,
  });
  assert.equal(r.decision, 'restore');
});

test('decideResumeCompatibility nodo modificado reinicia', () => {
  const pub = { id: 'n1', message: 'hola', transitions: [] };
  const hist = { id: 'n1', message: 'otro', transitions: [] };
  const r = decideResumeCompatibility({
    snapshotVersion: 'v10',
    publishedVersion: 'v11',
    publishedNode: pub,
    historicalLoaded: true,
    historicalNode: hist,
  });
  assert.equal(r.decision, 'restart');
  assert.equal(r.reason, 'node_modified');
});

test('resolveReentryPolicy legacy y degraded', () => {
  const prev = process.env.REENTRY_POLICY;
  process.env.REENTRY_POLICY = 'legacy';
  assert.equal(resolveReentryPolicy(), 'legacy');
  process.env.REENTRY_POLICY = prev ?? 'prompt';
  noteReentryColumn(false);
  assert.equal(resolveReentryPolicy(), 'degraded');
  noteReentryColumn(true);
});

test('classifyReentryInput prioriza human sobre fase', () => {
  assert.equal(classifyReentryInput('hablar con persona', 'pending'), 'human');
  assert.equal(classifyReentryInput('menú', 'pending'), 'fresh');
  assert.equal(classifyReentryInput('1', 'awaiting_choice'), 'continue');
  assert.equal(classifyReentryInput('zzz', 'awaiting_choice'), 'reprompt');
  assert.equal(classifyReentryInput('hola', 'pending'), 'present');
});