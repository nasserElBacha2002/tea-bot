import { hashAdminPassword } from '../services/password-hash.service.js';

/** Hash precalculado (password: exclusive-identity-boot-test) para subprocess sin async. */
export const SYNTHETIC_BOOT_ARGON2_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$pKngi1vFK3GhE1PuC/059g$TAa1I0QyTdpUkAuc34NcKdJZ2ezoC1Za3Lr3mxkBIAI';

/** @type {Map<string, string>} */
const hashByPassword = new Map();

/**
 * Credenciales sintéticas para tests (DIN-528).
 * @param {string} password
 */
export async function syntheticArgon2Hash(password) {
  const key = String(password);
  if (!hashByPassword.has(key)) {
    hashByPassword.set(key, await hashAdminPassword(key));
  }
  return hashByPassword.get(key);
}