/**
 * Errores de dominio/API con forma estable para HTTP y checkJs.
 */

export class HttpAppError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {number} [httpStatus]
   * @param {unknown} [details]
   */
  constructor(code, message, httpStatus = 400, details = undefined) {
    super(message);
    this.name = 'HttpAppError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.apiError = code;
    this.apiMessage = message;
    if (details !== undefined) {
      this.details = details;
    }
  }
}

/**
 * @param {string} code
 * @param {string} message
 * @param {number} [httpStatus]
 * @param {unknown} [details]
 * @returns {HttpAppError}
 */
export function createHttpAppError(code, message, httpStatus = 400, details = undefined) {
  return new HttpAppError(code, message, httpStatus, details);
}

/**
 * @param {unknown} value
 * @returns {value is HttpAppError}
 */
export function isHttpAppError(value) {
  return value instanceof HttpAppError;
}

/**
 * @typedef {object} ApiErrorFields
 * @property {string} [code]
 * @property {number} [httpStatus]
 * @property {string} [apiError]
 * @property {string} [apiMessage]
 * @property {unknown} [details]
 */

/**
 * Lee campos API desde HttpAppError o errores legacy con propiedades adjuntas.
 * @param {unknown} error
 * @returns {ApiErrorFields | null}
 */
export function readApiErrorFields(error) {
  if (error instanceof HttpAppError) {
    return {
      code: error.code,
      httpStatus: error.httpStatus,
      apiError: error.apiError,
      apiMessage: error.apiMessage,
      details: error.details,
    };
  }
  if (!(error instanceof Error)) {
    return null;
  }
  const legacy = /** @type {Error & ApiErrorFields} */ (error);
  if (!legacy.code && !legacy.apiError) {
    return null;
  }
  return {
    code: legacy.code,
    httpStatus: legacy.httpStatus,
    apiError: legacy.apiError,
    apiMessage: legacy.apiMessage,
    details: legacy.details,
  };
}