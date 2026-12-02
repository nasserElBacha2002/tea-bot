import test from 'node:test';
import assert from 'node:assert/strict';
import { parseListFilters, humanAttentionReplyAllowed } from './filters.js';

test('parseListFilters ignora status inválido y acepta reentryPending', () => {
  const filters = parseListFilters({
    status: 'nope',
    reentryPending: 'true',
    search: '  ana  ',
    sort: 'started_at_desc',
  });
  assert.equal(filters.status, undefined);
  assert.equal(filters.reentryPending, true);
  assert.equal(filters.search, 'ana');
  assert.equal(filters.sort, 'started_at_desc');
});

test('humanAttentionReplyAllowed exige agente y estado assigned/paused', () => {
  assert.equal(humanAttentionReplyAllowed({ status: 'assigned' }, null), false);
  assert.equal(
    humanAttentionReplyAllowed({ status: 'bot' }, { agentId: 'a1', role: 'admin' }),
    false,
  );
  assert.equal(
    humanAttentionReplyAllowed({ status: 'assigned' }, { agentId: 'a1', role: 'admin' }),
    true,
  );
});
