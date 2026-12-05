import conversationRepository from '../repositories/conversation.repository.js';
import sessionService from './session.service.js';
import { normalizeTwilioWhatsappNumber } from '../utils/twilio-phone.js';
import { isConversationDbEnabled } from '../db/index.js';
import { notifyConversationCreated, notifyConversationUpdated } from '../realtime/conversation-live.notify.js';
import conversationReopenService from './conversation-reopen.service.js';
import conversationBotLifecycleService from './conversation-bot-lifecycle.service.js';
import { CHANNEL_WHATSAPP } from '../constants/conversation-channels.js';

/** @internal exported for unit tests */
export function buildTwilioConversationFields(event) {
  const fromRaw = event.rawPayload?.From || '';
  const phoneNumber = normalizeTwilioWhatsappNumber(fromRaw || event.phone);
  return {
    channel: CHANNEL_WHATSAPP,
    provider: 'twilio',
    externalUserId: event.userId,
    phoneNumber,
  };
}

export function isEnabled() {
  return isConversationDbEnabled() && conversationRepository.isEnabled();
}

/**
 * @param {{ flowId?: string, userId?: string, phone?: string, text?: string, messageId?: string, media?: object[], rawPayload?: object }} event
 */
export async function findOrCreateTwilioConversation(event) {
  const { externalUserId, phoneNumber } = buildTwilioConversationFields(event);

  let conversation = await conversationRepository.findByChannelAndExternalUserId(
    CHANNEL_WHATSAPP,
    externalUserId,
  );

  if (!conversation && phoneNumber) {
    conversation = await conversationRepository.findByPhoneNumber(phoneNumber);
  }

  if (!conversation) {
    conversation = await conversationRepository.createConversation({
      channel: CHANNEL_WHATSAPP,
      provider: 'twilio',
      externalUserId,
      phoneNumber,
      status: 'bot',
      currentFlowId: event.flowId,
    });
    console.log(
      `[ConversationDB] conversation_created id=${conversation.id} phone=${phoneNumber || 'n/a'}`,
    );
    try {
      await sessionService.resetSession(externalUserId);
    } catch (error) {
      // The new conversation is already persisted; publish its notification even if legacy runtime cleanup fails.
      console.warn(
        `[ConversationDB] leftover_runtime_reset_failed id=${conversation.id} error=${error instanceof Error ? error.message : String(error)}`,
      );
    }
    notifyConversationCreated(conversation);
    return { conversation, created: true };
  }

  const patch = {};
  if (phoneNumber && conversation.phoneNumber !== phoneNumber) {
    patch.phoneNumber = phoneNumber;
  }
  if (event.flowId && !conversation.currentFlowId) {
    patch.currentFlowId = event.flowId;
  }
  if (Object.keys(patch).length > 0) {
    conversation = await conversationRepository.updateConversation(conversation.id, patch);
  }

  return { conversation, created: false };
}

export async function updateStatus(conversationId, status) {
  return conversationRepository.updateConversation(conversationId, { status });
}

export async function markWaitingHuman(conversationId, currentNodeKey) {
  const updated = await conversationRepository.updateConversation(conversationId, {
    status: 'waiting_human',
    assignedAgentId: null,
    currentNodeKey,
  });
  notifyConversationUpdated(updated);
  return updated;
}

export async function markAssigned(conversationId, agentId) {
  return conversationRepository.updateConversation(conversationId, {
    status: 'assigned',
    assignedAgentId: agentId,
  });
}

export async function markBotActive(conversationId) {
  return conversationRepository.updateConversation(conversationId, {
    status: 'bot',
    assignedAgentId: null,
  });
}

export async function closeConversation(conversationId, _reason) {
  return returnConversationToBot(conversationId);
}

export async function returnConversationToBot(conversationId) {
  const conversation = await conversationRepository.findById(conversationId);
  if (!conversation) return null;
  const { conversation: updated } = await conversationBotLifecycleService.returnConversationToBot(
    conversation,
  );
  return updated;
}

export async function reloadConversation(conversation) {
  if (!conversation?.id) return conversation;
  return (await conversationRepository.findById(conversation.id)) || conversation;
}

/**
 * Reabre una conversación cerrada antes de persistir un mensaje entrante.
 * @returns {Promise<object>} conversación actualizada (reabierta o sin cambios)
 */
export async function reopenClosedConversationIfNeeded(conversation, context = {}) {
  const result = await conversationReopenService.reopenFromInboundMessage(conversation, context);
  return result.conversation;
}
