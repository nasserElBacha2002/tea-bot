import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  hashAdminPassword,
  verifyPasswordHash,
  DOCUMENTED_HISTORIC_SHA256,
} from '../src/services/password-hash.service.js';
import { processTtyInputChunk } from './migrate-password-hashes-to-argon2.js';

const script = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  'migrate-password-hashes-to-argon2.js',
);
const botRoot = path.resolve(path.dirname(script), '..');

function runMigration(env, stdinPayload = '') {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script], {
      cwd: botRoot,
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'test',
        AUTH_MIGRATE_SKIP_DOTENV: 'true',
        ...env,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('spawn', () => {
      setTimeout(() => {
        if (stdinPayload) child.stdin.write(stdinPayload);
        child.stdin.end();
      }, 25);
    });
    child.on('close', (code) => {
      resolve({ code, stdout, stderr, combined: `${stdout}${stderr}` });
    });
  });
}

test('rechaza contraseña incorrecta', async () => {
  const sha = crypto.createHash('sha256').update('RealPass!', 'utf8').digest('hex');
  const result = await runMigration({ ADMIN_PASSWORD_HASH: sha }, 'wrong-pass\n');
  assert.notEqual(result.code, 0);
  assert.ok(!result.combined.includes('RealPass!'));
});

test('migra admin y operador y verifica ambos PHC', async () => {
  const adminPass = 'Admin-Dual-Δ!';
  const operatorPass = 'Operator-Dual-Ω!';
  const adminSha = crypto.createHash('sha256').update(adminPass, 'utf8').digest('hex');
  const opSha = crypto.createHash('sha256').update(operatorPass, 'utf8').digest('hex');
  const stdin = `${adminPass}\n${operatorPass}\n`;
  const result = await runMigration({
    ADMIN_PASSWORD_HASH: adminSha,
    CONVERSATIONS_OPERATOR_USERNAME: 'op-user',
    CONVERSATIONS_OPERATOR_PASSWORD_HASH: opSha,
  }, stdin);
  assert.equal(result.code, 0);
  const adminLine = result.stdout.match(/ADMIN_PASSWORD_HASH='(\$argon2id\$[^']+)'/);
  const opLine = result.stdout.match(/CONVERSATIONS_OPERATOR_PASSWORD_HASH='(\$argon2id\$[^']+)'/);
  assert.ok(adminLine);
  assert.ok(opLine);
  assert.equal(await verifyPasswordHash(adminPass, adminLine[1]), true);
  assert.equal(await verifyPasswordHash(operatorPass, opLine[1]), true);
});

test('admin correcto y operador incorrecto sin hashes emitidos', async () => {
  const adminPass = 'Admin-Ok-Only';
  const opPass = 'Operator-Real';
  const adminSha = crypto.createHash('sha256').update(adminPass, 'utf8').digest('hex');
  const opSha = crypto.createHash('sha256').update(opPass, 'utf8').digest('hex');
  const result = await runMigration({
    ADMIN_PASSWORD_HASH: adminSha,
    CONVERSATIONS_OPERATOR_USERNAME: 'op',
    CONVERSATIONS_OPERATOR_PASSWORD_HASH: opSha,
  }, `${adminPass}\nwrong-operator\n`);
  assert.notEqual(result.code, 0);
  assert.ok(!result.stdout.includes("ADMIN_PASSWORD_HASH='"));
  assert.ok(!result.stdout.includes("CONVERSATIONS_OPERATOR_PASSWORD_HASH='"));
});

test('falla operador sin éxito parcial utilizable si admin falla', async () => {
  const adminSha = crypto.createHash('sha256').update('only-admin', 'utf8').digest('hex');
  const opSha = crypto.createHash('sha256').update('only-op', 'utf8').digest('hex');
  const result = await runMigration({
    ADMIN_PASSWORD_HASH: adminSha,
    CONVERSATIONS_OPERATOR_USERNAME: 'op',
    CONVERSATIONS_OPERATOR_PASSWORD_HASH: opSha,
  }, 'wrong-admin\n');
  assert.notEqual(result.code, 0);
  assert.ok(!result.stdout.includes('CONVERSATIONS_OPERATOR_PASSWORD_HASH='));
});

test('contraseña con espacios inicial y final', async () => {
  const password = '  spaced-pass  ';
  const sha = crypto.createHash('sha256').update(password, 'utf8').digest('hex');
  const result = await runMigration({ ADMIN_PASSWORD_HASH: sha }, `${password}\n`);
  assert.equal(result.code, 0);
  const line = result.stdout.match(/ADMIN_PASSWORD_HASH='(\$argon2id\$[^']+)'/);
  assert.ok(line);
  assert.equal(await verifyPasswordHash(password, line[1]), true);
});

test('instalación nueva rechaza contraseña histórica expuesta', async () => {
  const result = await runMigration({
    AUTH_NEW_INSTALL: 'true',
    ADMIN_PASSWORD_HASH: '',
  }, 'Tea2026\nTea2026\n');
  assert.equal(result.code, 1);
  assert.match(result.stderr, /BLOQUEO|expuesta/i);
  assert.ok(!result.stdout.includes("ADMIN_PASSWORD_HASH='"));
});

test('instalación nueva admin y operador sin hashes previos', async () => {
  const adminPass = 'NewAdmin-Ω';
  const opPass = 'NewOp-Δ';
  const result = await runMigration({
    AUTH_NEW_INSTALL: 'true',
    ADMIN_PASSWORD_HASH: '',
    CONVERSATIONS_OPERATOR_USERNAME: 'synth-op',
    CONVERSATIONS_OPERATOR_PASSWORD_HASH: '',
  }, `${adminPass}\n${adminPass}\n${opPass}\n${opPass}\n`);
  assert.equal(result.code, 0);
  const adminLine = result.stdout.match(/ADMIN_PASSWORD_HASH='(\$argon2id\$[^']+)'/);
  const opLine = result.stdout.match(/CONVERSATIONS_OPERATOR_PASSWORD_HASH='(\$argon2id\$[^']+)'/);
  assert.ok(adminLine);
  assert.ok(opLine);
  assert.equal(await verifyPasswordHash(adminPass, adminLine[1]), true);
  assert.equal(await verifyPasswordHash(opPass, opLine[1]), true);
});

test('procesa pegado TTY multibloque con Unicode y Enter', () => {
  let state = '';
  const steps = ['café', '\u0301', ' secret', '\n'];
  for (const part of steps) {
    const { done, password } = processTtyInputChunk(state, part);
    state = password;
    if (done) break;
  }
  assert.equal(state, 'café\u0301 secret');
});

test('SIGINT durante espera de contraseña termina con código 130', async () => {
  const sha = crypto.createHash('sha256').update('interrupt-me', 'utf8').digest('hex');
  const result = await new Promise((resolve) => {
    const child = spawn(process.execPath, [script], {
      cwd: botRoot,
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'test',
        AUTH_MIGRATE_SKIP_DOTENV: 'true',
        ADMIN_PASSWORD_HASH: sha,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('spawn', () => {
      setTimeout(() => child.kill('SIGINT'), 80);
    });
    child.on('close', (code) => resolve({ code, stderr }));
  });
  assert.equal(result.code, 130);
});

test('instalación nueva sin hash legacy', async () => {
  const result = await runMigration({
    AUTH_NEW_INSTALL: 'true',
    ADMIN_PASSWORD_HASH: '',
  }, 'new-pass-1\nnew-pass-1\n');
  assert.equal(result.code, 0);
  assert.match(result.stdout, /ADMIN_PASSWORD_HASH='\$argon2id\$/);
});

test('falta ADMIN_PASSWORD_HASH sin AUTH_NEW_INSTALL', async () => {
  const result = await runMigration({ ADMIN_PASSWORD_HASH: '' }, '');
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /ADMIN_PASSWORD_HASH obligatorio/i);
});

test('detecta credencial histórica expuesta', async () => {
  const result = await runMigration(
    { ADMIN_PASSWORD_HASH: DOCUMENTED_HISTORIC_SHA256 },
    'Tea2026\n',
  );
  assert.equal(result.code, 1);
  assert.match(result.stderr, /BLOQUEO|expuesta/i);
});

test('omite hash ya Argon2id', async () => {
  const phc = await hashAdminPassword('already-migrated');
  const result = await runMigration({ ADMIN_PASSWORD_HASH: phc }, '');
  assert.equal(result.code, 0);
  assert.match(result.stdout, /ya es Argon2id/i);
});