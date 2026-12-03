import conversationRepository from '../repositories/conversation.repository.js';
import conversationMessageRepository from '../repositories/conversation-message.repository.js';
import { notifyConversationMessageCreated } from '../realtime/conversation-live.notify.js';
import { mapHumanHandoffPublic } from '../utils/conversation-inbox.mapper.js';
import { reloadConversation } from './conversation-lifecycle.service.js';

export async function persistOutboundBotMessage(conversation, reply, context = {}, options = {}) {
  const { transaction = null, deferNotify = false } = options;
  const message = await conversationMessageRepository.createMessage({
    conversationId: conversation.id,
    direction: 'outbound',
    senderType: 'bot',
    body: reply || '',
    provider: 'twilio',
    providerMessageId: context.providerMessageId || null,
    metadataJson: {
      generatedBy: context.generatedBy || 'flow_engine',
      flowId: context.flowId || conversation.currentFlowId,
      flowVersion: context.flowVersion || conversation.currentFlowVersion,
      nodeKey: context.nodeKey || conversation.currentNodeKey,
      event: context.event,
      handoffId: context.handoffId,
      ...context.metadataExtra,
    },
  }, { transaction });

  await conversationRepository.updateConversation(
    conversation.id,
    { lastMessageAt: new Date() },
    { transaction },
  );
  if (deferNotify) return message;

  const refreshed = await reloadConversation(conversation);
  notifyOutbound(refreshed, message, context);
  return message;
}

export async function publishPersistedOutbound(conversation, message, context = {}) {
  const refreshed = await reloadConversation(conversation);
  notifyOutbound(refreshed || conversation, message, context);
  return refreshed;
}

export async function persistInboundMessage(conversation, event, extraMetadata = {}, options = {}) {
  const message = await conversationMessageRepository.createMessage({
    conversationId: conversation.id,
    direction: 'inbound',
    senderType: 'user',
    body: event.text || '',
    provider: 'twilio',
    providerMessageId: event.messageId || null,
    rawPayloadJson: event.rawPayload || null,
    metadataJson: {
      flowId: event.flowId,
      userId: event.userId,
      ...extraMetadata,
    },
  });

  await conversationRepository.touchLastMessage(conversation.id);
  const refreshed = await reloadConversation(conversation);
  if (!options.deferNotify) {
    notifyConversationMessageCreated(refreshed, message);
  }
  return message;
}

function notifyOutbound(conversation, message, context = {}) {
  const notifyExtras = {};
  if (context.handoff) {
    notifyExtras.humanHandoff = mapHumanHandoffPublic(context.handoff);
  }
  notifyConversationMessageCreated(conversation, message, notifyExtras);
}
