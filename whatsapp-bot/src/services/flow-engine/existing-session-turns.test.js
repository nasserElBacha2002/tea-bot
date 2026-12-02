import test from 'node:test';
import assert from 'node:assert/strict';
import { tryCancelTurn } from './existing-session-turns.js';

test('tryCancelTurn ignora inputs que no son cancelación', async () => {
  const result = await tryCancelTurn({ input: '1', userId: 'u1' });
  assert.equal(result, null);
});
