import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  ARGON2_ID_PARAMS,
  ARGON2_STORED_PARAMS,
  hashAdminPassword,
  verifyPasswordHash,
  verifyLegacySha256PasswordHash,
  isLegacySha256PasswordHash,
  isValidStoredPasswordHash,
  parseArgon2idPhc,
} from './password-hash.service.js';

test('hashAdminPassword genera Argon2id con parámetros aprobados', async () => {
  const phc = await hashAdminPassword('synthetic-α-password!');
  assert.match(phc, /^\$argon2id\$/);
  const parsed = parseArgon2idPhc(phc);
  assert.equal(parsed?.memoryCost, ARGON2_ID_PARAMS.memoryCost);
  assert.equal(parsed?.timeCost, ARGON2_ID_PARAMS.timeCost);
  assert.equal(parsed?.parallelism, ARGON2_ID_PARAMS.parallelism);
});

test('verifyPasswordHash acepta contraseña correcta y rechaza incorrecta', async () => {
  const password = 'correct-synthetic';
  const phc = await hashAdminPassword(password);
  assert.equal(await verifyPasswordHash(password, phc), true);
  assert.equal(await verifyPasswordHash('wrong', phc), false);
});

test('rechaza SHA-256 en runtime', async () => {
  const legacy = crypto.createHash('sha256').update('legacy', 'utf8').digest('hex');
  assert.equal(isLegacySha256PasswordHash(legacy), true);
  assert.equal(isValidStoredPasswordHash(legacy), false);
  assert.equal(await verifyPasswordHash('legacy', legacy), false);
});

test('rechaza PHC con parámetros distintos a los aprobados', async () => {
  const excessive = '$argon2id$v=19$m=400000,t=50,p=8$aaa$bbb';
  assert.equal(isValidStoredPasswordHash(excessive), false);
  assert.equal(await verifyPasswordHash('x', excessive), false);
  const wrongM = '$argon2id$v=19$m=32768,t=2,p=1$aaa$bbb';
  assert.equal(isValidStoredPasswordHash(wrongM), false);
  const phc = await hashAdminPassword('approved-only');
  assert.equal(isValidStoredPasswordHash(phc), true);
  assert.deepEqual(parseArgon2idPhc(phc), {
    memoryCost: ARGON2_STORED_PARAMS.memoryCost,
    timeCost: ARGON2_STORED_PARAMS.timeCost,
    parallelism: ARGON2_STORED_PARAMS.parallelism,
  });
});

test('salt distinto en dos hashes del mismo password', async () => {
  const a = await hashAdminPassword('same');
  const b = await hashAdminPassword('same');
  assert.notEqual(a, b);
});

test('verifyLegacySha256 solo para migración offline', () => {
  const pass = 'migrate-me';
  const hex = crypto.createHash('sha256').update(pass, 'utf8').digest('hex');
  assert.equal(verifyLegacySha256PasswordHash(pass, hex), true);
  assert.equal(verifyLegacySha256PasswordHash('other', hex), false);
});

test('dos hashes Argon2 del mismo password verifican', async () => {
  const p = 'perf-synthetic';
  const a = await hashAdminPassword(p);
  const b = await hashAdminPassword(p);
  assert.equal(await verifyPasswordHash(p, a), true);
  assert.equal(await verifyPasswordHash(p, b), true);
});