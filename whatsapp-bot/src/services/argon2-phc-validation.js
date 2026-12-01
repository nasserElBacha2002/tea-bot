export const ARGON2_STORED_PARAMS = Object.freeze({
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
});

export const ARGON2_PHC_MAX_LENGTH = 256;
const ARGON2_VERSION = 19;
const SALT_BYTES = 16;
const HASH_BYTES = 32;

const PHC_FULL = /^\$argon2id\$v=(\d+)\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

/**
 * Decodifica segmento PHC base64 (sin padding explícito permitido en regex).
 * @param {string} segment
 * @param {number} expectedBytes
 */
function decodePhcSegment(segment, expectedBytes) {
  if (!segment) return false;
  let padded = segment;
  const mod = padded.length % 4;
  if (mod) padded += '='.repeat(4 - mod);
  let buf;
  try {
    buf = Buffer.from(padded, 'base64');
  } catch {
    return false;
  }
  if (buf.length !== expectedBytes) return false;
  return true;
}

/**
 * Validación estricta de formato Argon2id PHC para almacenamiento.
 * @param {string} value
 */
export function validateArgon2idPhcStorageFormat(value) {
  const trimmed = String(value || '').trim();
  if (!trimmed || trimmed.length > ARGON2_PHC_MAX_LENGTH) return false;

  const match = PHC_FULL.exec(trimmed);
  if (!match) return false;
  if (trimmed.includes('$', match[0].length)) return false;

  const version = Number(match[1]);
  const memoryCost = Number(match[2]);
  const timeCost = Number(match[3]);
  const parallelism = Number(match[4]);
  const saltB64 = match[5];
  const hashB64 = match[6];

  if (version !== ARGON2_VERSION) return false;
  const approved = ARGON2_STORED_PARAMS;
  if (
    memoryCost !== approved.memoryCost
    || timeCost !== approved.timeCost
    || parallelism !== approved.parallelism
  ) {
    return false;
  }

  if (!decodePhcSegment(saltB64, SALT_BYTES)) return false;
  if (!decodePhcSegment(hashB64, HASH_BYTES)) return false;

  return true;
}