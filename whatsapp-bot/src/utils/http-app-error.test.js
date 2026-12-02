import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  HttpAppError,
  createHttpAppError,
  isHttpAppError,
  readApiErrorFields,
} from './http-app-error.js';

describe('http-app-error', () => {
  it('exposes stable API fields on HttpAppError', () => {
    const err = createHttpAppError('NOT_FOUND', 'missing', 404, { id: 1 });
    assert.equal(err.name, 'HttpAppError');
    assert.equal(err.code, 'NOT_FOUND');
    assert.equal(err.httpStatus, 404);
    assert.equal(err.apiError, 'NOT_FOUND');
    assert.equal(err.apiMessage, 'missing');
    assert.deepEqual(err.details, { id: 1 });
    assert.ok(isHttpAppError(err));
  });

  it('reads legacy Error shapes via readApiErrorFields', () => {
    const legacy = new Error('forbidden');
    legacy.code = 'FORBIDDEN';
    legacy.httpStatus = 403;
    legacy.apiError = 'FORBIDDEN';
    legacy.apiMessage = 'forbidden';

    assert.ok(!isHttpAppError(legacy));
    const fields = readApiErrorFields(legacy);
    assert.deepEqual(fields, {
      code: 'FORBIDDEN',
      httpStatus: 403,
      apiError: 'FORBIDDEN',
      apiMessage: 'forbidden',
      details: undefined,
    });
  });

  it('returns null for plain errors', () => {
    assert.equal(readApiErrorFields(new Error('nope')), null);
    assert.equal(readApiErrorFields(null), null);
  });
});