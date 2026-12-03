import test from 'node:test';
import assert from 'node:assert/strict';
import conversationMessageRepository from '../repositories/conversation-message.repository.js';
import { persistInboundUserMessage } from './simulator-input-persistence.service.js';

test('la entrada del simulador permite un mensaje sin texto solo para un adjunto', async (t) => {
  const conversation = { id: 'conversation-test' };
  const create = t.mock.method(conversationMessageRepository, 'createMessage', async (message) => message);
  assert.equal(await persistInboundUserMessage(conversation, 'local-run', '  '), null);

  const inbound = await persistInboundUserMessage(conversation, 'local-run', '  ', { allowEmptyBody: true });
  assert.equal(create.mock.callCount(), 1);
  assert.deepEqual(inbound, {
    conversationId: conversation.id,
    direction: 'inbound',
    senderType: 'user',
    body: '',
    provider: 'internal',
    metadataJson: { generatedBy: 'simulator', sessionId: 'local-run' },
  });
});
