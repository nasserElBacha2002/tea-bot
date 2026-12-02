import test from 'node:test';
import assert from 'node:assert/strict';
import * as flowResolve from './flow-resolve.js';

test('flow-resolve types module carga', () => {
  assert.equal(typeof flowResolve, 'object');
});
