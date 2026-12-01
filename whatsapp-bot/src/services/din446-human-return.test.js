import test from 'node:test';
import assert from 'node:assert/strict';
import { parseListFilters } from './conversation-inbox.service.js';

test('parseListFilters acepta reentryPending', () => {
  assert.equal(parseListFilters({ reentryPending: 'true' }).reentryPending, true);
  assert.equal(parseListFilters({ reentryPending: '1' }).reentryPending, true);
  assert.equal(parseListFilters({ reentryPending: 'false' }).reentryPending, undefined);
  assert.equal(parseListFilters({}).reentryPending, undefined);
});