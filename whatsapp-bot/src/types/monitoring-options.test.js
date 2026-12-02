import test from 'node:test';
import assert from 'node:assert/strict';
import * as monitoringOptions from './monitoring-options.js';

test('monitoring-options types module carga', () => {
  assert.equal(typeof monitoringOptions, 'object');
});
