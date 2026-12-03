import conversationRepository from '../repositories/conversation.repository.js';
import conversationMessageRepository from '../repositories/conversation-message.repository.js';
import { notifyConversationMessageCreated } from '../realtime/conversation-live.notify.js';
import conversationReopenService from './conversation-reopen.service.js';
import { mapMessagePublic } from '../utils/conversation-inbox.mapper.js';
import inboundMediaService from './inbound-media.service.js';
import attachmentRepository from '../repositories/conversation-message-attachment.repository.js';
import {
  SIMULATOR_PROVIDER,
  displayNameForSimulatorStatus,
  ensureReady,
  findActiveBySessionId,
  findBySessionId,
  findOrCreateSessionConversation,
} from './simulator-conversation.service.js';
import { notifyWithHandoff } from './simulator-engine-persistence.service.js';

async function storeInputAttachment(conversation, message, attachment) {
  const buffer = Buffer.from(String(attachment.contentBase64), 'base64');
  await inboundMediaService.storeSimulatorUpload({
    conversation,
    message,
    buffer,
    mimeType: attachment.mimeType,
    originalName: attachment.fileName,
  });
  return attachmentRepository.findByMessageId(message.id);
}

export async function persistInboundUserMessage(conversation, sessionId, text, { allowEmptyBody = false } = {}) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed && !allowEmptyBody) return null;
  return conversationMessageRepository.createMessage({
    conversationId: conversation.id,
    direction: 'inbound',
    senderType: 'user',
    body: trimmed,
    provider: SIMULATOR_PROVIDER,
    metadataJson: { generatedBy: 'simulator', sessionId },
  });
}

export async function emitUserInbound(conversation, inbound, attachments = []) {
  if (!inbound) return;
  const updated = await conversationRepository.updateConversation(conversation.id, {
    lastMessageAt: new Date(),
  });
  notifyConversationMessageCreated(updated, inbound, { attachments });
}

/**
 * Persiste entrada del usuario ANTES de ejecutar FlowEngine y emite WebSocket.
 */
export async function persistUserInputBeforeEngine({
  sessionId,
  text,
  flowId = null,
  flowVersion = null,
  attachment = null,
}) {
  if (!(await ensureReady())) return null;

  const trimmed = String(text ?? '').trim();
  const hasAttachment = Boolean(attachment?.contentBase64);
  if (!trimmed && !hasAttachment) return null;

  let conversation = await findBySessionId(sessionId);
  let created = false;
  if (!conversation) {
    const row = await findOrCreateSessionConversation(sessionId, { flowId, flowVersion });
    conversation = row.conversation;
    created = row.created;
  } else if (conversation.status === 'closed') {
    const reopened = await conversationReopenService.reopenFromInboundMessage(conversation, {
      flowId,
    });
    conversation = reopened.conversation;
  }

  const inbound = await persistInboundUserMessage(conversation, sessionId, trimmed, {
    allowEmptyBody: hasAttachment,
  });
  let attachments = [];
  if (inbound && hasAttachment) {
    attachments = await storeInputAttachment(conversation, inbound, attachment);
  }
  await emitUserInbound(conversation, inbound, attachments);

  return {
    conversation,
    created,
    inbound,
    attachments,
    mediaOnly: hasAttachment && !trimmed,
    inboundMessage: inbound
      ? mapMessagePublic(inbound, { attachments })
      : null,
  };
}

export async function persistHumanModeInbound(sessionId, text, attachment = null) {
  if (!(await ensureReady())) return null;
  const conversation = await findActiveBySessionId(sessionId);
  if (!conversation) return null;

  const hasAttachment = Boolean(attachment?.contentBase64);
  const trimmed = String(text ?? '').trim();
  if (!trimmed && !hasAttachment) return null;

  const inbound = await persistInboundUserMessage(conversation, sessionId, trimmed, {
    allowEmptyBody: hasAttachment,
  });
  if (!inbound) return null;

  let attachments = [];
  if (hasAttachment) {
    attachments = await storeInputAttachment(conversation, inbound, attachment);
  }

  const updated = await conversationRepository.updateConversation(conversation.id, {
    displayName: displayNameForSimulatorStatus(conversation.status),
    lastMessageAt: new Date(),
  });
  notifyConversationMessageCreated(updated, inbound, { attachments });
  await notifyWithHandoff(updated);
  return {
    conversationId: updated.id,
    inboundMessage: mapMessagePublic(inbound, { attachments }),
    mediaOnly: hasAttachment && !trimmed,
  };
}
