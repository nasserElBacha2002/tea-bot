import test from 'node:test';
import assert from 'node:assert/strict';
import conversationMessageRepository from '../../repositories/conversation-message.repository.js';
import { listConversationMessagePages } from './messages-pages.js';
import twilioMessageDeliveryService from '../twilio-message-delivery.service.js';
import attachmentRepository from '../../repositories/conversation-message-attachment.repository.js';

test('listConversationMessagePages usa offset/limit', async () => {
  const prevList = conversationMessageRepository.listByConversationId;
  const prevCount = conversationMessageRepository.countByConversationId;
  const prevAttach = attachmentRepository.findByMessageIds;
  const prevDelivery = twilioMessageDeliveryService.buildDeliveryStatusMapForMessages;
  const prevMap = twilioMessageDeliveryService.mapMessagesPublicWithDelivery;
  conversationMessageRepository.listByConversationId = async () => [{ id: 'm1' }];
  conversationMessageRepository.countByConversationId = async () => 1;
  attachmentRepository.findByMessageIds = async () => [];
  twilioMessageDeliveryService.buildDeliveryStatusMapForMessages = async () => new Map();
  twilioMessageDeliveryService.mapMessagesPublicWithDelivery = (messages) => messages;
  const res = await listConversationMessagePages('c1', {
    limit: 10,
    offset: 0,
    order: 'asc',
    aroundMessageId: null,
    beforeMessageId: null,
    afterMessageId: null,
    tail: false,
  }, {});
  conversationMessageRepository.listByConversationId = prevList;
  conversationMessageRepository.countByConversationId = prevCount;
  attachmentRepository.findByMessageIds = prevAttach;
  twilioMessageDeliveryService.buildDeliveryStatusMapForMessages = prevDelivery;
  twilioMessageDeliveryService.mapMessagesPublicWithDelivery = prevMap;
  assert.equal(res.total, 1);
  assert.equal(res.items[0].id, 'm1');
});
