import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import conversationRepository from '../../repositories/conversation.repository.js';
import { resolveInboxAttachmentFile } from './attachments.js';

const original = conversationRepository.getConversationById;

afterEach(() => {
  conversationRepository.getConversationById = original;
});

test('resolveInboxAttachmentFile NOT_FOUND si no hay conversación', async () => {
  conversationRepository.getConversationById = async () => null;
  await assert.rejects(
    () => resolveInboxAttachmentFile('c1', 'm1', 'a1'),
    (err) => err.code === 'NOT_FOUND',
  );
});
