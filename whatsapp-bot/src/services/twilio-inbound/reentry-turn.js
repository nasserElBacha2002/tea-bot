import messagePersistence from '../message-persistence.service.js';
import conversationReentryService from '../conversation-reentry.service.js';
import conversationService from '../conversation.service.js';
import flowEngine from '../flow-engine.service.js';
import humanHandoffService from '../human-handoff.service.js';
import { twilioTurnOutboundId } from '../../monitoring/webhook-events.service.js';
import { classifyOutbound, humanSkip, indeterminate } from './locked-context.js';

const PERSISTED_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function persistPresentedReentry(event, superseded, presented, statusVersionAtStart) {
  const outbound = await messagePersistence.safeRun(
    'handleOutbound',
    () => messagePersistence.handleOutbound(
      { conversation: superseded.conversation, dbSession: null },
      presented,
      event,
      statusVersionAtStart,
    ),
    { required: true },
  );
  const blocked = classifyOutbound(outbound, superseded.conversation);
  if (blocked) return blocked;
  return {
    kind: 'bot',
    conversation: superseded.conversation,
    result: presented,
    reply: presented.reply,
    shouldSendTwiml: true,
    replyAuthorized: true,
  };
}

async function persistReentryReply(superseded, statusVersionAtStart, event) {
  const finished = await messagePersistence.finishReentry(
    superseded,
    statusVersionAtStart,
    { providerMessageId: twilioTurnOutboundId(event.messageId) },
  );
  if (finished?.decision === 'INDETERMINATE') {
    return indeterminate(finished.conversation || superseded.conversation, finished.reason);
  }
  if (finished?.suppressedByTakeover || finished?.decision === 'SUPPRESS') {
    return humanSkip(finished.conversation || superseded.conversation);
  }
  if (!finished?.reentryReply) {
    throw new Error('reentry outbound was not persisted');
  }
  if (superseded.action !== 'present_node') {
    await conversationReentryService.resetRuntime(superseded.conversation);
  }
  return {
    kind: 'reentry',
    conversation: finished.conversation || superseded.conversation,
    result: null,
    reply: finished.reentryReply,
    shouldSendTwiml: true,
    replyAuthorized: true,
  };
}

export async function handleFreshConversationReentry(event, conversationContext, statusVersionAtStart, flowOpts) {
  const freshConversation = await messagePersistence.safeRun(
    'reloadBeforeOutbound',
    () => conversationService.reloadConversation(conversationContext?.conversation),
    { required: true },
  );
  if (!freshConversation?.reentryJson) return null;

  const superseded = await conversationReentryService.consumeInbound(
    freshConversation,
    event.text || '',
    { providerMessageId: event.messageId || null },
  );
  if (superseded?.action === 'human_skip') {
    return humanSkip(superseded.conversation);
  }
  if (superseded?.action === 'present_entry' || superseded?.action === 'legacy_cleared') {
    await conversationReentryService.resetRuntime(superseded.conversation);
    const presented = await flowEngine.resolveIncomingMessage({
      userId: event.userId,
      text: event.text,
      flowId: event.flowId,
      flowMode: flowOpts.flowMode,
      flowSnapshot: flowOpts.flowSnapshot,
      perfContext: flowOpts.perfContext,
      conversationContext: superseded.conversation,
    });
    return persistPresentedReentry(event, superseded, presented, statusVersionAtStart);
  }
  if (superseded?.reply) {
    return persistReentryReply(superseded, statusVersionAtStart, event);
  }
  return null;
}

export async function persistHandoffOrBot(event, conversationContext, result, statusVersionAtStart) {
  const isHandoff = humanHandoffService.isEngineHandoffResult(result);
  if (isHandoff) {
    const handoffPersist = await messagePersistence.safeRun(
      'handleHumanHandoff',
      () => messagePersistence.handleHumanHandoff(conversationContext, result, event),
      { required: true },
    );
    if (handoffPersist?.shouldSendTwiml === false) {
      return humanSkip(conversationContext?.conversation);
    }
    return {
      kind: 'human_handoff',
      conversation: conversationContext?.conversation ?? null,
      result,
      reply: handoffPersist?.reply || result.reply,
      shouldSendTwiml: handoffPersist?.shouldSendTwiml !== false,
      replyAuthorized: Boolean(handoffPersist?.shouldSendTwiml),
    };
  }

  const outbound = await messagePersistence.safeRun(
    'handleOutbound',
    () => messagePersistence.handleOutbound(
      conversationContext,
      result,
      event,
      statusVersionAtStart,
    ),
    { required: true },
  );
  const blocked = classifyOutbound(outbound, conversationContext?.conversation);
  if (blocked) return blocked;

  return {
    kind: 'bot',
    conversation: conversationContext?.conversation ?? null,
    result,
    reply: result.reply,
    shouldSendTwiml: true,
    replyAuthorized: conversationContext?.conversation?.id
      ? PERSISTED_ID.test(String(conversationContext.conversation.id))
        ? outbound?.decision === 'ALLOW'
        : true
      : true,
  };
}
