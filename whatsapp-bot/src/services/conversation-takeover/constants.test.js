import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MANUAL_REASSIGN_EVENT,
  MANUAL_TAKEOVER_EVENT,
  TAKEOVER_BLOCK_SHARED_INBOX,
} from './constants.js';

test('constantes de toma manual son estables', () => {
  assert.equal(MANUAL_TAKEOVER_EVENT, 'manual_takeover');
  assert.equal(MANUAL_REASSIGN_EVENT, 'manual_reassign');
  assert.equal(TAKEOVER_BLOCK_SHARED_INBOX, 'shared_inbox');
});
