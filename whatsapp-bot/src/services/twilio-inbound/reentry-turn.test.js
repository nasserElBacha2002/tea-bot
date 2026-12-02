import test from 'node:test';
import assert from 'node:assert/strict';
import conversationService from '../conversation.service.js';
import { handleFreshConversationReentry } from './reentry-turn.js';

test('handleFreshConversationReentry sin reentryJson es null', async () => {
  const prev = conversationService.reloadConversation;
  conversationService.reloadConversation = async () => ({ id: 'c1' });
  const result = await handleFreshConversationReentry(
    { userId: 'u1', text: 'hola' },
    { conversation: { id: 'c1' } },
    1,
    {},
  );
  conversationService.reloadConversation = prev;
  assert.equal(result, null);
});
