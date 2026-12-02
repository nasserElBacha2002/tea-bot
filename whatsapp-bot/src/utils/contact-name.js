import { createHttpAppError } from './http-app-error.js';

const MAX_CONTACT_NAME_LENGTH = 150;
const CONTACT_NAME_PATTERN = /^[\p{L}\p{M}][\p{L}\p{M}\s'.-]*$/u;

/**
 * @param {unknown} raw
 * @returns {string | null}
 */
export function normalizeContactName(raw) {
  if (raw == null) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  return trimmed;
}

/**
 * @param {unknown} raw
 * @returns {string}
 */
export function validateContactName(raw) {
  const normalized = normalizeContactName(raw);
  if (!normalized) {
    throw createHttpAppError('INVALID_CONTACT_NAME', 'El nombre no puede estar vacío', 400);
  }
  if (normalized.length > MAX_CONTACT_NAME_LENGTH) {
    throw createHttpAppError(
      'CONTACT_NAME_TOO_LONG',
      `El nombre no puede superar ${MAX_CONTACT_NAME_LENGTH} caracteres`,
      400,
    );
  }
  if (!CONTACT_NAME_PATTERN.test(normalized)) {
    throw createHttpAppError(
      'INVALID_CONTACT_NAME',
      'El nombre solo puede contener letras, espacios, acentos, apóstrofes y guiones',
      400,
    );
  }
  return normalized;
}

export { MAX_CONTACT_NAME_LENGTH };
