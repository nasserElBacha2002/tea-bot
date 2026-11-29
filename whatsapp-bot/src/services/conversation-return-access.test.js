import test from 'node:test';
import assert from 'node:assert/strict';
import { assertExclusiveReturnAllowed } from './conversation-return-access.js';

const owner = { agentId: 'agent-ana', username: 'ana', role: 'conversations_only' };
const other = { agentId: 'agent-luis', username: 'luis', role: 'conversations_only' };
const locked = { status: 'assigned', assignedAgentId: 'agent-ana' };

test('el dueno puede devolver la atencion exclusiva', () => {
  assert.doesNotThrow(() => assertExclusiveReturnAllowed(locked, owner, { takeoverEnabled: true }));
});

test('otro operador del panel tambien puede devolver el inbox compartido', () => {
  assert.doesNotThrow(() => assertExclusiveReturnAllowed(locked, other, { takeoverEnabled: true }));
});

test('un actor sin permiso no devuelve la conversacion', () => {
  assert.throws(
    () => assertExclusiveReturnAllowed(locked, { role: 'unknown', agentId: 'x' }, { takeoverEnabled: true }),
    (error) => error.code === 'FORBIDDEN' && error.httpStatus === 403,
  );
});
