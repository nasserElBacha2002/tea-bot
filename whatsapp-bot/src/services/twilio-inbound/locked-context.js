import sessionService from '../session.service.js';
import messagePersistence from '../message-persistence.service.js';
import flowEngine from '../flow-engine.service.js';
import { nowMs, roundMs } from '../../utils/perf-timer.js';

export function humanSkip(conversation) {
  return {
    kind: 'human_mode_skip',
    conversation: conversation || null,
    result: null,
    reply: null,
    shouldSendTwiml: false,
  };
}

export function indeterminate(conversation, reason) {
  return {
    kind: 'reply_indeterminate',
    conversation: conversation || null,
    result: null,
    reply: null,
    shouldSendTwiml: false,
    reason: reason || 'indeterminate',
  };
}

export function classifyOutbound(outbound, conversation) {
  if (outbound?.decision === 'SUPPRESS') return humanSkip(outbound.conversation || conversation);
  if (outbound?.decision === 'INDETERMINATE') {
    return indeterminate(outbound.conversation || conversation, outbound.reason);
  }
  return null;
}

export async function loadInboundContext(event) {
  const replay = await messagePersistence.safeRun(
    'replayCommittedTurn',
    () => messagePersistence.replayCommittedTurn(event),
    { required: true },
  );
  if (replay) return { early: replay };

  const conversationContext = await messagePersistence.safeRun(
    'handleInbound',
    () => messagePersistence.handleInbound(event),
    { required: true },
  );
  const statusVersionAtStart = conversationContext?.conversation?.statusVersion ?? null;

  if (conversationContext?.decision === 'INDETERMINATE') {
    return { early: indeterminate(conversationContext.conversation, conversationContext.reason) };
  }
  if (conversationContext?.skipFlowEngine) {
    if (conversationContext.reentryReply) {
      return {
        early: {
          kind: 'reentry',
          conversation: conversationContext.conversation,
          result: null,
          reply: conversationContext.reentryReply,
          shouldSendTwiml: true,
          replyAuthorized: true,
        },
      };
    }
    return { early: humanSkip(conversationContext.conversation) };
  }
  return { conversationContext, statusVersionAtStart };
}

export async function resetSessionIfFlowChanged(event, conversationContext, perfContext) {
  const existingSession = sessionService.getSession(event.userId, perfContext);
  if (!(existingSession && existingSession.flowId !== event.flowId)) return;
  console.warn(
    `[TwilioWebhook] provider=${event.provider} userId=${event.userId} sessionFlow=${existingSession.flowId} requestedFlow=${event.flowId} action=reset_session`,
  );
  await messagePersistence.safeRun('handleRuntimeSessionReset', () =>
    messagePersistence.handleRuntimeSessionReset(event, conversationContext),
  );
  await sessionService.resetSession(event.userId, perfContext);
}

export async function resolveEngineTurn(event, { perfContext, flowSnapshot, flowMode, inboundCapturedAt, conversation }) {
  const engineStart = nowMs();
  const result = await flowEngine.resolveIncomingMessage({
    userId: event.userId,
    text: event.text,
    flowId: event.flowId,
    flowMode,
    flowSnapshot,
    perfContext,
    conversationContext: conversation ?? null,
    inboundEventAt: inboundCapturedAt || event?.inboundCapturedAt || null,
  });
  perfContext?.add?.('engineMs', roundMs(nowMs() - engineStart));
  return result;
}
