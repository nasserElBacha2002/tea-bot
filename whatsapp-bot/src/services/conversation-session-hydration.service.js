import sessionService from './session.service.js';
import { normalizeTwilioWhatsappNumber } from '../utils/twilio-phone.js';
import { resolveHydrationNodeKey, shouldHydrateRuntimeSession } from '../utils/conversation-flow-lifecycle.js';

/**
 * Hidrata sessionService desde la sesión activa en DB si no hay sesión en memoria.
 * No hidrata si el flujo todavía no se presentó (FIRST_CONTACT).
 */
export async function hydrateRuntimeSessionIfNeeded(userId, dbSession, event, conversation = null) {
  const memorySession = sessionService.getSession(userId);
  if (memorySession) return memorySession;

  if (!dbSession) return null;
  if (!shouldHydrateRuntimeSession(dbSession, conversation)) {
    return null;
  }

  const extra = {
    provider: event.provider,
    phone: normalizeTwilioWhatsappNumber(event.rawPayload?.From) || event.phone,
    flowVersion: dbSession.flowVersion,
  };

  const resumeNodeKey = resolveHydrationNodeKey(dbSession, conversation);
  if (!resumeNodeKey) return null;

  await sessionService.createSession(
    userId,
    dbSession.flowId,
    resumeNodeKey,
    {
      ...extra,
      conversationId: conversation?.id ? String(conversation.id).toLowerCase() : undefined,
    },
  );

  await sessionService.updateSession(userId, {
    variables: dbSession.variablesJson || {},
    __historyOverride: Array.isArray(dbSession.historyJson) ? dbSession.historyJson : [],
    currentNode: resumeNodeKey,
    flowId: dbSession.flowId,
    flowVersion: dbSession.flowVersion,
    answers: dbSession.trackingJson?.answers || {},
    visitedNodes: Array.isArray(dbSession.trackingJson?.visitedNodes)
      ? dbSession.trackingJson.visitedNodes
      : [],
    transitionTrail: Array.isArray(dbSession.trackingJson?.transitionTrail)
      ? dbSession.trackingJson.transitionTrail
      : [],
    lastUserMessage: dbSession.trackingJson?.lastUserMessage || '',
    startedAt: dbSession.trackingJson?.startedAt || undefined,
  });

  return sessionService.getSession(userId);
}
