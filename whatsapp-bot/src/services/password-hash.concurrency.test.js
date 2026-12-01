import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashAdminPassword,
  verifyPasswordHash,
  getDummyArgon2Hash,
  configurePasswordVerifyLimitsForTests,
  getPasswordVerifyMetricsForTests,
  resetPasswordVerifyStateForTests,
} from './password-hash.service.js';

test.beforeEach(() => {
  resetPasswordVerifyStateForTests();
});

test('límite concurrente rechaza con PASSWORD_VERIFY_BUSY', async () => {
  const phc = await hashAdminPassword('concurrency-pass');
  configurePasswordVerifyLimitsForTests({ maxConcurrent: 1, maxQueue: 0 });

  const slow = verifyPasswordHash('concurrency-pass', phc);
  let busyErr = null;
  try {
    await verifyPasswordHash('concurrency-pass', phc);
  } catch (err) {
    busyErr = err;
  }
  assert.equal(busyErr?.code, 'PASSWORD_VERIFY_BUSY');
  await slow;
  const metrics = getPasswordVerifyMetricsForTests();
  assert.equal(metrics.inFlight, 0);
  assert.equal(metrics.queued, 0);
});

test('libera semáforo si verify falla', async () => {
  const phc = await hashAdminPassword('ok-pass');
  configurePasswordVerifyLimitsForTests({ maxConcurrent: 2, maxQueue: 0 });
  await verifyPasswordHash('wrong', phc);
  assert.equal(getPasswordVerifyMetricsForTests().inFlight, 0);
  await verifyPasswordHash('ok-pass', phc);
});

test('inicialización concurrente del hash dummy es única', async () => {
  resetPasswordVerifyStateForTests();
  const [a, b, c] = await Promise.all([
    getDummyArgon2Hash(),
    getDummyArgon2Hash(),
    getDummyArgon2Hash(),
  ]);
  assert.equal(a, b);
  assert.equal(b, c);
});

test('métricas de concurrencia bajo defaults 4/8', () => {
  resetPasswordVerifyStateForTests();
  const metrics = getPasswordVerifyMetricsForTests();
  assert.equal(metrics.maxConcurrent, 4);
  assert.equal(metrics.maxQueue, 8);
});

test('verificaciones paralelas dentro del límite completan', async () => {
  const phc = await hashAdminPassword('parallel-pass');
  configurePasswordVerifyLimitsForTests({ maxConcurrent: 4, maxQueue: 8 });
  const results = await Promise.all(
    Array.from({ length: 4 }, () => verifyPasswordHash('parallel-pass', phc)),
  );
  assert.ok(results.every(Boolean));
});