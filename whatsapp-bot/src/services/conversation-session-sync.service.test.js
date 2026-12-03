import test from 'node:test';
import assert from 'node:assert/strict';
import { syncSessionFromFlowEngine } from './conversation-session-sync.service.js';
import conversationRepository from '../repositories/conversation.repository.js';
import conversationSessionRepository from '../repositories/conversation-session.repository.js';
import sessionService from './session.service.js';

test('la sincronización escribe posición y sesión con la misma transacción del turno', async (t) => {
  const transaction = {};
  const conversation = { id: 'conversation-test', currentFlowId: 'f-test' };
  const dbSession = { id: 'session-test' };
  const position = t.mock.method(conversationRepository, 'updateFlowPositionIfNoReentry', async () => conversation);
  const session = t.mock.method(conversationSessionRepository, 'updateSession', async () => dbSession);
  const bind = t.mock.method(sessionService, 'bindConversationId', async () => {});

  const result = await syncSessionFromFlowEngine(conversation, dbSession, 'local-user', {
    currentNodeId: 'next',
    variables: { count: 1 },
  }, transaction);

  assert.equal(result, dbSession);
  assert.deepEqual(bind.mock.calls[0].arguments, ['local-user', conversation.id]);
  assert.equal(position.mock.calls[0].arguments[1].currentNodeKey, 'next');
  assert.deepEqual(position.mock.calls[0].arguments[2], { transaction, fenced: true });
  assert.deepEqual(session.mock.calls[0].arguments[1].variablesJson, { count: 1 });
  assert.deepEqual(session.mock.calls[0].arguments[2], { transaction });
});
