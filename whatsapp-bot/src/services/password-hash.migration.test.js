import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  hashAdminPassword,
  verifyLegacySha256PasswordHash,
  verifyPasswordHash,
  passwordMatchesDocumentedHistoricExposure,
} from './password-hash.service.js';

test('migración conserva contraseña: SHA legacy verifica y Argon2 acepta la misma', async () => {
  const password = 'Migration-Synthetic-Δ-528';
  const legacy = crypto.createHash('sha256').update(password, 'utf8').digest('hex');
  assert.equal(verifyLegacySha256PasswordHash(password, legacy), true);

  const phc = await hashAdminPassword(password);
  assert.equal(await verifyPasswordHash(password, phc), true);
});

test('detección de credencial histórica expuesta', () => {
  const historicPass = 'Tea2026';
  const historicHash = crypto.createHash('sha256').update(historicPass, 'utf8').digest('hex');
  assert.equal(passwordMatchesDocumentedHistoricExposure(historicPass, historicHash), true);
  assert.equal(passwordMatchesDocumentedHistoricExposure('other', historicHash), false);
});