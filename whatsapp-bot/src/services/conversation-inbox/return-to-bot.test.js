import test from 'node:test';
import assert from 'node:assert/strict';

import conversationRepository from '../../repositories/conversation.repository.js';
import conversationMessageRepository from '../../repositories/conversation-message.repository.js';
import conversationBotLifecycleService from '../conversation-bot-lifecycle.service.js';
import { returnInboxConversationToBot } from './return-to-bot.js';

const original = {
  getConversationById: conversationRepository.getConversationById,
  createMessage: conversationMessageRepository.createMessage,
  returnConversationToBot: conversationBotLifecycleService.returnConversationToBot,
};

test.afterEach(() => {
  conversationRepository.getConversationById = original.getConversationById;
  conversationMessageRepository.createMessage = original.createMessage;
  conversationBotLifecycleService.returnConversationToBot = original.returnConversationToBot;
});

test('returnInboxConversationToBot propaga NOT_FOUND', async () => {
  conversationRepository.getConversationById = async () => null;
  await assert.rejects(
    () => returnInboxConversationToBot('00000000-0000-4000-8000-000000000001'),
    (err) => err.code === 'NOT_FOUND',
  );
});