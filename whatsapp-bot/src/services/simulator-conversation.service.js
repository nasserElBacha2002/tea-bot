import conversationRepository from '../repositories/conversation.repository.js';
import { ensureConversationDbReady } from '../db/conversation-db-health.js';
import { isConversationDbEnabled } from '../db/index.js';
import { notifyConversationClosed, notifyConversationCreated } from '../realtime/conversation-live.notify.js';
import conversationReopenService from './conversation-reopen.service.js';

export const SIMULATOR_CHANNEL = 'simulator';
export const SIMULATOR_PROVIDER = 'internal';

export function simulatorExternalUserId(sessionId) {
  return `simulator:${sessionId}`;
}

export function simulatorRuntimeUserId(sessionId) {
  return `simulator:${sessionId}`;
}

export function displayNameForSimulatorStatus(status) {
  switch (status) {
    case 'waiting_human':
      return 'Simulación - Esperando humano';
    case 'assigned':
      return 'Simulación - Asignada';
    case 'closed':
      return 'Simulación - Cerrada';
    case 'paused':
      return 'Simulación - Pausada';
    default:
      return 'Simulación - Bot activo';
  }
}

export function isEnabled() {
  return isConversationDbEnabled();
}

export async function ensureReady() {
  if (!isEnabled()) return false;
  await ensureConversationDbReady();
  return true;
}

export async function findBySessionId(sessionId) {
  return conversationRepository.findByChannelAndExternalUserId(
    SIMULATOR_CHANNEL,
    simulatorExternalUserId(sessionId),
  );
}

export async function findActiveBySessionId(sessionId) {
  const conv = await findBySessionId(sessionId);
  if (!conv || conv.status === 'closed') return null;
  return conv;
}

export async function closeSessionConversation(sessionId) {
  if (!(await ensureReady())) return null;
  const conv = await findBySessionId(sessionId);
  if (!conv || conv.status === 'closed') return null;
  const closed = await conversationRepository.updateConversation(conv.id, {
    status: 'closed',
    closedAt: new Date(),
    displayName: displayNameForSimulatorStatus('closed'),
  });
  notifyConversationClosed(closed);
  return closed;
}

export async function findOrCreateSessionConversation(sessionId, { flowId, flowVersion }) {
  let conv = await findBySessionId(sessionId);
  if (conv) {
    if (conv.status === 'closed') {
      const reopened = await conversationReopenService.reopenFromInboundMessage(conv, {
        flowId,
      });
      conv = reopened.conversation;
    }
    return { conversation: conv, created: false };
  }

  const created = await conversationRepository.createConversation({
    channel: SIMULATOR_CHANNEL,
    provider: SIMULATOR_PROVIDER,
    externalUserId: simulatorExternalUserId(sessionId),
    displayName: displayNameForSimulatorStatus('bot'),
    status: 'bot',
    currentFlowId: flowId ?? null,
    currentFlowVersion: flowVersion ?? null,
  });

  notifyConversationCreated(created);
  return { conversation: created, created: true };
}
