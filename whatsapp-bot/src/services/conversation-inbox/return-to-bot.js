import conversationRepository from '../../repositories/conversation.repository.js';
import conversationMessageRepository from '../../repositories/conversation-message.repository.js';
import conversationBotLifecycleService from '../conversation-bot-lifecycle.service.js';
import { isManualTakeoverEnabled } from '../conversation-takeover.service.js';
import { mapConversationPublic } from '../../utils/conversation-inbox.mapper.js';
import {
  RETURN_TO_BOT_BODY,
  RETURN_TO_BOT_EVENT,
} from '../../utils/conversation-reentry-policy.js';
import { notifyConversationReturnedToBot } from '../../realtime/conversation-live.notify.js';
import { REASON_CODES, ensureCorrelationId } from '../conversation-attention-transition-log.js';
import { createHttpAppError } from '../../utils/http-app-error.js';

const appError = createHttpAppError;

/**
 * @param {string} conversationId
 * @param {{
 *   resolutionNote?: string | null,
 *   systemMessage?: string,
 *   generatedBy?: string,
 *   actor?: object | null,
 * }} [options]
 */
export async function returnInboxConversationToBot(conversationId, {
  resolutionNote = null,
  systemMessage = RETURN_TO_BOT_BODY,
  generatedBy = 'agent_inbox',
  actor = null,
} = {}) {
  const conversation = await conversationRepository.getConversationById(conversationId);
  if (!conversation) {
    throw appError('NOT_FOUND', 'Conversación no encontrada', 404);
  }

  const correlationId = ensureCorrelationId();
  const reasonCode = generatedBy === 'agent_inbox_close'
    ? REASON_CODES.inboxClose
    : REASON_CODES.inboxReturn;
  const { conversation: updated } = await conversationBotLifecycleService.returnConversationToBot(
    conversation,
    {
      resolutionNote,
      actor,
      takeoverEnabled: isManualTakeoverEnabled(),
      correlationId,
      reasonCode,
    },
  );

  await conversationMessageRepository.createMessage({
    conversationId,
    direction: 'outbound',
    senderType: 'system',
    body: systemMessage,
    provider: conversation.provider,
    metadataJson: { event: RETURN_TO_BOT_EVENT, generatedBy },
  });

  const result = { conversation: mapConversationPublic(updated) };
  notifyConversationReturnedToBot(updated);
  return result;
}