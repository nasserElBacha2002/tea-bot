import test from 'node:test';
import assert from 'node:assert/strict';
import { validateArgon2idPhcStorageFormat, ARGON2_PHC_MAX_LENGTH } from './argon2-phc-validation.js';
import { hashAdminPassword, isValidStoredPasswordHash } from './password-hash.service.js';

test('hash generado cumple validación estricta', async () => {
  const phc = await hashAdminPassword('strict-validation');
  assert.equal(validateArgon2idPhcStorageFormat(phc), true);
  assert.equal(isValidStoredPasswordHash(phc), true);
});

function syntheticPhc({ version = 19, saltBytes = 16, hashBytes = 32, m = 19456, t = 2, p = 1 }) {
  const salt = Buffer.alloc(saltBytes, 3).toString('base64').replace(/=+$/, '');
  const digest = Buffer.alloc(hashBytes, 7).toString('base64').replace(/=+$/, '');
  return `$argon2id$v=${version}$m=${m},t=${t},p=${p}$${salt}$${digest}`;
}

test('rechaza versión distinta de 19', () => {
  assert.equal(validateArgon2idPhcStorageFormat(syntheticPhc({ version: 18 })), false);
});

test('rechaza parámetros correctos con salt inválido (longitud)', () => {
  assert.equal(validateArgon2idPhcStorageFormat(syntheticPhc({ saltBytes: 8 })), false);
});

test('rechaza digest con longitud incorrecta', () => {
  assert.equal(validateArgon2idPhcStorageFormat(syntheticPhc({ hashBytes: 16 })), false);
});

test('rechaza segmentos vacíos y datos extra', () => {
  assert.equal(validateArgon2idPhcStorageFormat('$argon2id$v=19$m=19456,t=2,p=1$$aaaa'), false);
  const extra = `${syntheticPhc({})}EXTRA`;
  assert.equal(validateArgon2idPhcStorageFormat(extra), false);
});

test('rechaza longitud excesiva', () => {
  const long = `x${'a'.repeat(ARGON2_PHC_MAX_LENGTH)}`;
  assert.equal(validateArgon2idPhcStorageFormat(long), false);
});