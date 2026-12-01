import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OUTCOMES,
  TRANSITION_TYPES,
} from './conversation-attention-transition-codes.js';
import { shouldPersistAttentionTransition } from './conversation-attention-transition-audit.js';

test('shouldPersistAttentionTransition omite takeover y reassign duplicados', () => {
  const base = {
    conversationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    outcome: OUTCOMES.confirmed,
  };
  assert.equal(
    shouldPersistAttentionTransition({
      ...base,
      transitionType: TRANSITION_TYPES.manualTakeover,
    }),
    false,
  );
  assert.equal(
    shouldPersistAttentionTransition({
      ...base,
      transitionType: TRANSITION_TYPES.manualReassign,
    }),
    false,
  );
  assert.equal(
    shouldPersistAttentionTransition({
      ...base,
      transitionType: TRANSITION_TYPES.returnToBot,
    }),
    true,
  );
});

test('shouldPersistAttentionTransition exige campos mínimos', () => {
  assert.equal(
    shouldPersistAttentionTransition({
      transitionType: TRANSITION_TYPES.returnToBot,
      outcome: OUTCOMES.confirmed,
    }),
    false,
  );
  assert.equal(
    shouldPersistAttentionTransition({
      conversationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      transitionType: TRANSITION_TYPES.returnToBot,
    }),
    false,
  );
});