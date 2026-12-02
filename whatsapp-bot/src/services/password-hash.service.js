import crypto from 'crypto';
import argon2 from 'argon2';
import { validateArgon2idPhcStorageFormat } from './argon2-phc-validation.js';
import { getAuthLimitConfig } from '../utils/auth-limit-config.js';
import { createHttpAppError } from '../utils/http-app-error.js';

/** Parámetros OWASP aprobados DIN-528 (KiB para memoryCost). */
export const ARGON2_ID_PARAMS = Object.freeze({
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  hashLength: 32,
  saltLength: 16,
});

export { ARGON2_STORED_PARAMS, ARGON2_PHC_MAX_LENGTH } from './argon2-phc-validation.js';

const SHA256_HEX = /^[a-f0-9]{64}$/i;
const PHC_PREFIX = /^\$argon2id\$v=(\d+)\$m=(\d+),t=(\d+),p=(\d+)\$/;

export const DOCUMENTED_HISTORIC_SHA256 =
  'e6cb496be6f8ec1bb9ece061e9d5589919c6d63d1cfde5bc0095f78d657ce29d';

let maxConcurrentOverride = null;
let maxQueueOverride = null;

function resolveVerifyLimits() {
  const cfg = getAuthLimitConfig();
  return {
    maxConcurrent: maxConcurrentOverride ?? cfg.passwordVerifyMaxConcurrent,
    maxQueue: maxQueueOverride ?? cfg.passwordVerifyMaxQueue,
  };
}

let inFlight = 0;
/** @type {Array<() => void>} */
const waiters = [];

let dummyHashPromise = null;

function timingSafeEqualStrings(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function releaseVerifySlot() {
  const { maxConcurrent } = resolveVerifyLimits();
  inFlight = Math.max(0, inFlight - 1);
  if (waiters.length > 0 && inFlight < maxConcurrent) {
    const next = waiters.shift();
    inFlight += 1;
    next();
  }
}

async function acquireVerifySlot() {
  const { maxConcurrent, maxQueue } = resolveVerifyLimits();
  if (inFlight < maxConcurrent) {
    inFlight += 1;
    return;
  }
  if (waiters.length >= maxQueue) {
    throw createHttpAppError('PASSWORD_VERIFY_BUSY', 'password_verify_overloaded', 503);
  }
  await new Promise((resolve) => {
    waiters.push(() => {
      resolve();
    });
  });
}

/**
 * @param {string} encoded
 * @returns {{ memoryCost: number, timeCost: number, parallelism: number } | null}
 */
export function parseArgon2idPhc(encoded) {
  const value = String(encoded || '').trim();
  if (!validateArgon2idPhcStorageFormat(value)) return null;
  const head = PHC_PREFIX.exec(value);
  if (!head) return null;
  return {
    memoryCost: Number(head[2]),
    timeCost: Number(head[3]),
    parallelism: Number(head[4]),
  };
}

export function isLegacySha256PasswordHash(value) {
  return SHA256_HEX.test(String(value || '').trim());
}

/**
 * Hash válido para runtime (Argon2id PHC). Rechaza SHA-256 legacy.
 * @param {string} value
 */
export function isValidStoredPasswordHash(value) {
  const trimmed = String(value || '').trim();
  if (!trimmed) return false;
  if (isLegacySha256PasswordHash(trimmed)) return false;
  return validateArgon2idPhcStorageFormat(trimmed);
}

/**
 * Solo para el script de migración offline (nunca en login).
 * @param {string} plainPassword
 * @param {string} storedHashHex
 */
export function verifyLegacySha256PasswordHash(plainPassword, storedHashHex) {
  if (!plainPassword || !storedHashHex) return false;
  const normalized = String(storedHashHex).trim().toLowerCase();
  if (!SHA256_HEX.test(normalized)) return false;
  const digest = crypto.createHash('sha256').update(String(plainPassword), 'utf8').digest('hex');
  return timingSafeEqualStrings(digest, normalized);
}

export function passwordMatchesDocumentedHistoricExposure(plainPassword, storedHash) {
  const shaOk = verifyLegacySha256PasswordHash(plainPassword, storedHash);
  const hashMatches = timingSafeEqualStrings(
    String(storedHash || '').trim().toLowerCase(),
    DOCUMENTED_HISTORIC_SHA256,
  );
  return shaOk && hashMatches;
}

/** Instalación nueva (sin hash legacy): bloquea la contraseña de exposición documentada. */
export function plainPasswordIsDocumentedHistoricExposure(plainPassword) {
  return passwordMatchesDocumentedHistoricExposure(plainPassword, DOCUMENTED_HISTORIC_SHA256);
}

/**
 * @param {string} plainPassword
 */
export async function hashAdminPassword(plainPassword) {
  return argon2.hash(String(plainPassword), ARGON2_ID_PARAMS);
}

/**
 * @param {string} plainPassword
 * @param {string} storedPhc
 */
export async function verifyPasswordHash(plainPassword, storedPhc) {
  if (!plainPassword || !storedPhc || typeof storedPhc !== 'string') return false;
  const trimmed = storedPhc.trim();
  if (isLegacySha256PasswordHash(trimmed)) return false;
  if (!isValidStoredPasswordHash(trimmed)) return false;

  await acquireVerifySlot();
  let verified = false;
  try {
    verified = await argon2.verify(trimmed, String(plainPassword));
  } catch {
    verified = false;
  } finally {
    releaseVerifySlot();
  }
  return verified;
}

/** Hash Argon2 válido para igualar coste en intentos con usuario inexistente. */
export async function getDummyArgon2Hash() {
  if (!dummyHashPromise) {
    dummyHashPromise = hashAdminPassword('__tea_bot_dummy_verify_only__');
  }
  return dummyHashPromise;
}

export function resetPasswordVerifyStateForTests() {
  inFlight = 0;
  waiters.length = 0;
  dummyHashPromise = null;
  maxConcurrentOverride = null;
  maxQueueOverride = null;
}

/** @param {{ maxConcurrent?: number, maxQueue?: number } | null} limits */
export function configurePasswordVerifyLimitsForTests(limits) {
  if (limits == null) {
    maxConcurrentOverride = null;
    maxQueueOverride = null;
    return;
  }
  if (limits.maxConcurrent != null) maxConcurrentOverride = limits.maxConcurrent;
  if (limits.maxQueue != null) maxQueueOverride = limits.maxQueue;
}

export function getPasswordVerifyMetricsForTests() {
  const { maxConcurrent, maxQueue } = resolveVerifyLimits();
  return {
    inFlight,
    queued: waiters.length,
    maxConcurrent,
    maxQueue,
  };
}