import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertExpectedStatusVersion,
  assertReassignableLocked,
  attentionSnapshot,
  clearPendingReentry,
} from './snapshot.js';

test('attentionSnapshot lee reentry pendiente', () => {
  const snap = attentionSnapshot({
    status: 'assigned',
    assignedAgentId: 'a1',
    statusVersion: 3,
    currentNodeKey: 'n1',
    reentryJson: { status: 'pending' },
  });
  assert.equal(snap.reentryStatus, 'pending');
  assert.equal(clearPendingReentry({ reentryJson: { status: 'pending' } }), true);
});

test('assertExpectedStatusVersion lanza 409 si no coincide', () => {
  assert.throws(
    () => assertExpectedStatusVersion({ statusVersion: 2 }, 1),
    (err) => err.code === 'STATUS_VERSION_CONFLICT' && err.httpStatus === 409,
  );
});

test('assertReassignableLocked rechaza cerradas', () => {
  assert.throws(
    () => assertReassignableLocked({ status: 'closed', assignedAgentId: 'a1' }),
    (err) => err.code === 'CONVERSATION_CLOSED',
  );
});
