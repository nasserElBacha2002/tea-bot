import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyClosureFromFinalStatus,
  CLOSURE_OUTCOMES,
  buildSqlClosureOutcomeCase,
  isCountableEpisodeOutcome,
} from './conversation-closure-outcome.js';

test('classifyClosureFromFinalStatus', () => {
  assert.deepEqual(classifyClosureFromFinalStatus('completed'), {
    closureOutcome: CLOSURE_OUTCOMES.resolved,
    closureReasonCode: 'completed',
  });
  assert.deepEqual(classifyClosureFromFinalStatus('abandoned'), {
    closureOutcome: CLOSURE_OUTCOMES.unresolved,
    closureReasonCode: 'abandoned',
  });
  assert.deepEqual(classifyClosureFromFinalStatus('human_handoff'), {
    closureOutcome: CLOSURE_OUTCOMES.escalated,
    closureReasonCode: 'human_handoff',
  });
  assert.deepEqual(classifyClosureFromFinalStatus('info_provided', 'inactivity_timeout'), {
    closureOutcome: CLOSURE_OUTCOMES.resolved,
    closureReasonCode: 'info_provided',
  });
  assert.deepEqual(classifyClosureFromFinalStatus(''), {
    closureOutcome: null,
    closureReasonCode: null,
  });
  assert.deepEqual(classifyClosureFromFinalStatus('future_status_xyz'), {
    closureOutcome: CLOSURE_OUTCOMES.unknown,
    closureReasonCode: 'future_status_xyz',
  });
});

test('buildSqlClosureOutcomeCase incluye unknown y unresolved explícitos', () => {
  const sql = buildSqlClosureOutcomeCase('final_status');
  assert.match(sql, /THEN N'unresolved'/);
  assert.match(sql, /THEN N'unknown'/);
  assert.match(sql, /inactivity_timeout/);
});

test('isCountableEpisodeOutcome', () => {
  assert.equal(isCountableEpisodeOutcome(CLOSURE_OUTCOMES.unresolved), true);
  assert.equal(isCountableEpisodeOutcome(CLOSURE_OUTCOMES.unknown), false);
  assert.equal(isCountableEpisodeOutcome(null), false);
});