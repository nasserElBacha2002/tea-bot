import assert from 'node:assert/strict';
import test from 'node:test';
import sql from 'mssql';
import {
  resetSessionAppLockPoolForTests,
  RETENTION_SWEEP_LOCK_RESOURCE,
  tryAcquireSessionAppLock,
  verifySessionAppLockHeld,
} from './session-app-lock.js';

test('verifySessionAppLockHeld propagates a SQL query failure', async (t) => {
  const databaseEnv = {
    CONVERSATION_DB_ENABLED: 'true',
    DB_SERVER: 'lock-test.invalid',
    DB_NAME: 'lock_test',
    DB_USER: 'test',
    DB_PASSWORD: 'test',
  };
  const previousEnv = Object.fromEntries(
    Object.keys(databaseEnv).map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, databaseEnv);
  t.after(() => {
    resetSessionAppLockPoolForTests();
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const failure = new Error('SQL lock verification failed');
  const request = {
    input() {},
    async query(statement) {
      if (statement.includes('sp_getapplock')) return { recordset: [{ return_code: 0 }] };
      assert.match(statement, /APPLOCK_TEST/);
      throw failure;
    },
  };
  const session = { on() {}, request: () => request };
  const pool = { on() {}, connect: async () => session };
  t.mock.method(sql.ConnectionPool.prototype, 'connect', async () => pool);

  const lock = await tryAcquireSessionAppLock(RETENTION_SWEEP_LOCK_RESOURCE);
  assert.equal(lock.acquired, true);
  await assert.rejects(
    verifySessionAppLockHeld(RETENTION_SWEEP_LOCK_RESOURCE),
    (error) => error === failure,
  );
});
