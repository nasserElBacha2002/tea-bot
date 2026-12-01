import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashAdminPassword } from '../src/services/password-hash.service.js';

const script = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  'verify-argon2-env-for-docker.js',
);

function runVerify(env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script], {
      env: { PATH: process.env.PATH, NODE_ENV: 'test', ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let combined = '';
    child.stdout.on('data', (c) => { combined += c; });
    child.stderr.on('data', (c) => { combined += c; });
    child.on('close', (code) => resolve({ code, combined }));
  });
}

test('valida admin y operador cuando operador está habilitado', async () => {
  const adminPhc = await hashAdminPassword('synth-admin-docker');
  const opPhc = await hashAdminPassword('synth-op-docker');
  const result = await runVerify({
    ADMIN_PASSWORD_HASH: adminPhc,
    CONVERSATIONS_OPERATOR_USERNAME: 'synth-op',
    CONVERSATIONS_OPERATOR_PASSWORD_HASH: opPhc,
  });
  assert.equal(result.code, 0);
  assert.match(result.combined, /ADMIN_PASSWORD_HASH/);
  assert.match(result.combined, /CONVERSATIONS_OPERATOR_PASSWORD_HASH/);
});

test('falla si falta hash de operador con username', async () => {
  const adminPhc = await hashAdminPassword('only-admin');
  const result = await runVerify({
    ADMIN_PASSWORD_HASH: adminPhc,
    CONVERSATIONS_OPERATOR_USERNAME: 'orphan-op',
  });
  assert.notEqual(result.code, 0);
});