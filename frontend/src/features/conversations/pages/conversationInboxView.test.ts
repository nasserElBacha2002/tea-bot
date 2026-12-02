import { describe, expect, it } from 'vitest';
import {
  describeDetailLoadError,
  describeListLoadError,
  isConversationPersistenceFailure,
} from './conversationInboxView';

describe('conversationInboxView', () => {
  it('detecta una falla de persistencia por código o 503', () => {
    expect(isConversationPersistenceFailure({ code: 'DB_CONNECTION_FAILED', status: 500, message: 'db' })).toBe(true);
    expect(isConversationPersistenceFailure({ code: 'OTHER', status: 503, message: 'down' })).toBe(true);
    expect(isConversationPersistenceFailure({ code: 'OTHER', status: 400, message: 'no' })).toBe(false);
  });

  it('oculta el error de lista cuando la persistencia ya falló', () => {
    expect(describeListLoadError(new Error('lista'), true, true)).toBeNull();
    expect(describeListLoadError(new Error('lista'), true, false)).toBe('lista');
  });

  it('traduce un 404 de detalle', () => {
    const error = Object.assign(new Error('missing'), { status: 404, code: 'NOT_FOUND' });
    expect(describeDetailLoadError(error, true)).toBe('Conversación no encontrada');
  });
});
