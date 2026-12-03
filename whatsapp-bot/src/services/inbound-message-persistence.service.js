import { hasInboundMedia } from '../adapters/twilio/twilio-inbound.adapter.js';
import attachmentRepository from '../repositories/conversation-message-attachment.repository.js';
import inboundMediaService from './inbound-media.service.js';
import inboundMediaFetchService from './inbound-media-fetch.service.js';
import { twilioTurnOutboundId } from '../monitoring/webhook-events.service.js';
import conversationService from './conversation.service.js';
import conversationBotLifecycleService from './conversation-bot-lifecycle.service.js';
import conversationReentryService from './conversation-reentry.service.js';
import humanHandoffRepository from '../repositories/human-handoff.repository.js';
import sessionService from './session.service.js';
import { isConversationInHumanMode } from '../utils/handoff-detection.js';
import { shouldBlockBotFlow } from '../utils/conversation-handoff-policy.js';
import { notifyConversationMessageCreated } from '../realtime/conversation-live.notify.js';

function inboundSkipMetadata(conversation, activeHandoff = null) {
  if (conversation.status === 'assigned') {
    return { botSkipped: true, skipReason: 'conversation_assigned' };
  }
  if (conversation.status === 'paused') {
    return { botSkipped: true, skipReason: 'conversation_paused' };
  }
  if (conversation.status === 'waiting_human') {
    return { botSkipped: true, skipReason: 'conversation_waiting_human' };
  }
  if (activeHandoff) {
    return { botSkipped: true, skipReason: 'inconsistent_active_handoff' };
  }
  return { botSkipped: true, skipReason: 'conversation_waiting_human' };
}

/**
 * Antes del motor: conversación + mensaje inbound + sesión DB + hidratación opcional.
 * @returns {Promise<{ conversation: object, dbSession: object | null, skipFlowEngine?: boolean, mediaOnly?: boolean } | null>}
 */
export async function handleInbound(event, finishReentry) {
  if (!conversationService.isEnabled()) return null;

  const { conversation: initial } = await conversationService.findOrCreateTwilioConversation(event);
  let conversation = await conversationService.reloadConversation(initial);
  await sessionService.bindConversationId(event.userId, conversation.id);

  if (conversation.status === 'closed') {
    conversation = await conversationService.reopenClosedConversationIfNeeded(conversation, {
      providerMessageId: event.messageId || null,
    });
  }
  const outboundId = twilioTurnOutboundId(event.messageId);

  if (isConversationInHumanMode(conversation)) {
    await persistInboundWithMedia(
      conversation,
      event,
      inboundSkipMetadata(conversation),
    );
    return { conversation, dbSession: null, skipFlowEngine: true };
  }

  const activeHandoff = await humanHandoffRepository.findLatestActiveByConversationId(
    conversation.id,
  );
  if (shouldBlockBotFlow(conversation, activeHandoff)) {
    await persistInboundWithMedia(
      conversation,
      event,
      inboundSkipMetadata(conversation, activeHandoff),
    );
    return { conversation, dbSession: null, skipFlowEngine: true };
  }

  const inactivityReferenceAt = conversation.lastMessageAt ?? conversation.createdAt ?? null;

  await persistInboundWithMedia(conversation, event);
  conversation = await conversationService.reloadConversation(conversation);

  if (!String(event.text || '').trim() && hasInboundMedia(event)) {
    return { conversation, dbSession: null, skipFlowEngine: true, mediaOnly: true };
  }

  const reentry = await conversationReentryService.consumeInbound(conversation, event.text || '', {
    providerMessageId: event.messageId || null,
    inactivityReferenceAt,
  });
  if (reentry?.action && reentry.action !== 'delegate') {
    return finishReentry(reentry, null, { providerMessageId: outboundId });
  }
  if (reentry?.conversation) conversation = reentry.conversation;

  const normalized = await conversationBotLifecycleService.normalizeLegacyBotStateIfNeeded(
    conversation,
  );
  conversation = normalized.conversation;

  const { session: dbSession } = await conversationService.getOrCreateActiveSession(
    conversation,
    { flowId: event.flowId },
  );

  await conversationService.hydrateRuntimeSessionIfNeeded(
    event.userId,
    dbSession,
    event,
    conversation,
  );

  return { conversation, dbSession, skipFlowEngine: false };
}

export async function persistInboundWithMedia(conversation, event, extraMetadata = {}) {
  const message = await conversationService.persistInboundMessage(
    conversation,
    event,
    extraMetadata,
    { deferNotify: true },
  );
  let attachments = [];
  if (inboundMediaService.isEnabled() && hasInboundMedia(event)) {
    await inboundMediaService.ensureInboundAttachmentRows({ conversation, message, event });
    inboundMediaFetchService.scheduleNudge();
    attachments = await attachmentRepository.findByMessageId(message.id);
  }
  const refreshed = await conversationService.reloadConversation(conversation);
  notifyConversationMessageCreated(refreshed, message, { attachments });
  return message;
}

/**
 * Si el runtime resetea sesión (cambio de flow en URL), cerrar sesiones DB activas.
 */
export async function handleRuntimeSessionReset(event, conversationContext) {
  if (!conversationService.isEnabled() || !conversationContext?.conversation) return;
  await conversationService.endActiveSessionsForConversation(
    conversationContext.conversation.id,
  );
}
