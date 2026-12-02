import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import conversationRepository from '../../repositories/conversation.repository.js';
import { buildOwnedAgentOutboundContext } from './agent-outbound-context.js';

const original = conversationRepository.getConversationById;

afterEach(() => {
  conversationRepository.getConversationById = original;
});

test('buildOwnedAgentOutboundContext FORBIDDEN sin actor', async () => {
  await assert.rejects(
    () => buildOwnedAgentOutboundContext('c1', null),
    (err) => err.code === 'FORBIDDEN',
  );
});

test('buildOwnedAgentOutboundContext NOT_FOUND si no hay conversación', async () => {
  conversationRepository.getConversationById = async () => null;
  await assert.rejects(
    () => buildOwnedAgentOutboundContext('c1', { id: 'u1', role: 'admin' }),
    (err) => err.code === 'NOT_FOUND' || err.code === 'FORBIDDEN',
  );
});
