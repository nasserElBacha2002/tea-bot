import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import conversationMessageRepository from '../../repositories/conversation-message.repository.js';
import { OUTBOUND_DELIVERY_STATES } from './constants.js';
import { deliverReservedMessage } from './delivery.js';

const originalFindById = conversationMessageRepository.findById;

afterEach(() => {
  conversationMessageRepository.findById = originalFindById;
});

test('deliverReservedMessage reusa mensaje ya confirmado', async () => {
  conversationMessageRepository.findById = async () => ({
    id: 'msg-1',
    providerMessageId: null,
    body: 'hola',
    metadataJson: { outboundDelivery: { state: OUTBOUND_DELIVERY_STATES.CONFIRMED } },
  });
  const result = await deliverReservedMessage({
    ctx: { conversation: { id: 'c1', phoneNumber: '+54911' } },
    persisted: { message: { id: 'msg-1' }, attachmentRow: null },
    trimmedBody: 'hola',
    isSeedConversation: async () => false,
    shouldCallTwilio: () => true,
    callTwilio: async () => {
      throw new Error('no debería llamar Twilio');
    },
    finalizeDelivery: async () => ({}),
    acquireDispatchLease: async () => true,
  });
  assert.equal(result.ok, true);
  assert.equal(result.idempotent, true);
});
