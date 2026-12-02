import test from 'node:test';
import assert from 'node:assert/strict';
import { OUTBOUND_DELIVERY_STATES } from './constants.js';

test('OUTBOUND_DELIVERY_STATES incluye confirmed y uncertain', () => {
  assert.equal(OUTBOUND_DELIVERY_STATES.CONFIRMED, 'confirmed');
  assert.equal(OUTBOUND_DELIVERY_STATES.UNCERTAIN, 'uncertain');
});
