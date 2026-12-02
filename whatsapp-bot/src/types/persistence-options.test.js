import test from 'node:test';
import assert from 'node:assert/strict';
import * as persistenceOptions from './persistence-options.js';

test('persistence-options types module carga', () => {
  assert.equal(typeof persistenceOptions, 'object');
});
