import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyOutbound, humanSkip, indeterminate } from './locked-context.js';

test('classifyOutbound suprime decision SUPPRESS', () => {
  const blocked = classifyOutbound({ decision: 'SUPPRESS', conversation: { id: 'c1' } }, null);
  assert.equal(blocked.kind, 'human_mode_skip');
});

test('classifyOutbound marca indeterminado', () => {
  const blocked = classifyOutbound({ decision: 'INDETERMINATE', reason: 'lease' }, { id: 'c1' });
  assert.equal(blocked.kind, 'reply_indeterminate');
  assert.equal(blocked.reason, 'lease');
});

test('humanSkip e indeterminate tienen TwiML apagado', () => {
  assert.equal(humanSkip(null).shouldSendTwiml, false);
  assert.equal(indeterminate(null, 'x').shouldSendTwiml, false);
});
