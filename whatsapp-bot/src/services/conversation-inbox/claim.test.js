import test from 'node:test';
import assert from 'node:assert/strict';
import conversationRepository from '../../repositories/conversation.repository.js';
import { claimInboxConversation } from './claim.js';

const original = { getConversationById: conversationRepository.getConversationById };

test.afterEach(() => {
  conversationRepository.getConversationById = original.getConversationById;
});

test('claimInboxConversation NOT_FOUND si no hay conversación', async () => {
  conversationRepository.getConversationById = async () => null;
  await assert.rejects(
    () => claimInboxConversation('00000000-0000-4000-8000-000000000001', 'agent-1'),
    (err) => err.code === 'NOT_FOUND' || err.code === 'FORBIDDEN',
  );
});

test('claimInboxConversation CONVERSATION_CLOSED en estado closed', async () => {
  conversationRepository.getConversationById = async () => ({
    id: '00000000-0000-4000-8000-000000000001',
    status: 'closed',
  });
  await assert.rejects(
    () => claimInboxConversation('00000000-0000-4000-8000-000000000001', 'agent-1'),
    (err) => err.code === 'CONVERSATION_CLOSED' || err.code === 'FORBIDDEN',
  );
});