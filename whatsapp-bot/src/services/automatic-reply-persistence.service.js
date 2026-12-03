import conversationMessageRepository from '../repositories/conversation-message.repository.js';
import { twilioTurnOutboundId } from '../monitoring/webhook-events.service.js';
import conversationService from './conversation.service.js';
import conversationReentryService from './conversation-reentry.service.js';
import sessionService from './session.service.js';
import { conversationTurnGuard } from './conversation-turn-guard.service.js';

/**
 * Si el outbound de este MessageSid ya commiteó, el turno no se vuelve a ejecutar.
 * El cuerpo guardado es la respuesta que se puede repetir. No es la entrega de WhatsApp.
 */
export async function replayCommittedTurn(event) {
  if (!conversationService.isEnabled()) return null;
  const providerMessageId = twilioTurnOutboundId(event?.messageId);
  if (!providerMessageId) return null;
  const message = await conversationMessageRepository.findByProviderMessageId('twilio', providerMessageId);
  if (!message) return null;
  const eventName = String(message.metadataJson?.event || '');
  const reply = message.body || null;
  const base = {
    conversation: { id: message.conversationId },
    result: null,
    reply,
    shouldSendTwiml: Boolean(reply),
    replyAuthorized: true,
    replayed: true,
  };
  if (eventName === 'human_handoff_requested') return { ...base, kind: 'human_handoff' };
  if (eventName.startsWith('reentry_')) return { ...base, kind: 'reentry' };
  return { ...base, kind: 'bot' };
}

/**
 * Una sola respuesta. present_entry y legacy_cleared delegan la presentación al motor,
 * con la sesión en memoria ya reseteada para que el texto no se matchee.
 */
export async function finishReentry(reentry, statusVersionAtStart = null, options = {}) {
  const conversation = reentry.conversation;
  if (reentry.action === 'human_skip') {
    return { conversation, dbSession: null, skipFlowEngine: true, decision: 'SUPPRESS' };
  }
  if (reentry.action === 'present_entry' || reentry.action === 'legacy_cleared') {
    await conversationReentryService.resetRuntime(conversation);
    return { conversation, dbSession: null, skipFlowEngine: false, decision: 'ALLOW' };
  }

  const context = {
    flowId: conversation.currentFlowId,
    flowVersion: conversation.currentFlowVersion,
    nodeKey: reentry.nodeKey || conversation.currentNodeKey,
    event: reentry.action === 'handoff' ? 'human_handoff_requested' : `reentry_${reentry.action}`,
    handoffId: reentry.handoff?.id,
    handoff: reentry.handoff,
    providerMessageId: options.providerMessageId || null,
  };
  const decision = await authorizeBotReply(
    conversation,
    statusVersionAtStart ?? conversation.statusVersion ?? null,
    reentry.reply,
    context,
  );
  if (decision.decision === 'SUPPRESS') {
    return {
      conversation: decision.conversation || conversation,
      dbSession: null,
      skipFlowEngine: true,
      suppressedByTakeover: true,
      decision: 'SUPPRESS',
    };
  }
  if (decision.decision !== 'ALLOW') {
    return {
      conversation: decision.conversation || conversation,
      dbSession: null,
      skipFlowEngine: true,
      decision: decision.decision,
      reason: decision.reason,
    };
  }
  if (!decision.persisted) {
    await conversationService.persistOutboundBotMessage(conversation, reentry.reply, context);
  }

  return {
    conversation: decision.conversation || conversation,
    dbSession: reentry.dbSession || null,
    skipFlowEngine: true,
    reentryReply: reentry.reply,
    decision: 'ALLOW',
  };
}

/**
 * Después del motor: mensaje outbound + sync sesión/conversación (modo bot).
 */
export async function handleOutbound(conversationContext, engineResult, event, statusVersionAtStart = null) {
  if (!conversationService.isEnabled() || !conversationContext?.conversation) {
    return { decision: 'ALLOW', reason: 'persistence_disabled' };
  }

  const { conversation, dbSession } = conversationContext;
  const memorySession = sessionService.getSession(event.userId);
  const context = {
    flowId: engineResult.flowId,
    flowVersion: memorySession?.flowVersion,
    nodeKey: engineResult.currentNodeId,
    providerMessageId: twilioTurnOutboundId(event?.messageId),
  };
  let synced = false;
  const decision = await authorizeBotReply(
    conversation,
    statusVersionAtStart ?? conversation.statusVersion ?? null,
    engineResult.reply,
    context,
    async (transaction, locked) => {
      await conversationService.syncSessionFromFlowEngine(
        locked,
        dbSession,
        event.userId,
        engineResult,
        transaction,
      );
      synced = true;
    },
  );
  if (decision.decision !== 'ALLOW') return decision;
  if (!decision.persisted) {
    await conversationService.persistOutboundBotMessage(conversation, engineResult.reply, context);
  }
  if (!synced) {
    await conversationService.syncSessionFromFlowEngine(
      decision.conversation || conversation,
      dbSession,
      event.userId,
      engineResult,
    );
  }
  return { decision: 'ALLOW', reason: decision.reason };
}

async function authorizeBotReply(conversation, statusVersionAtStart, reply, context, alongside = null) {
  const decision = await conversationTurnGuard.authorizeAutomaticReply({
    conversation,
    statusVersionAtStart,
    persist: async (transaction, locked) => {
      const message = await conversationService.persistOutboundBotMessage(
        locked,
        reply,
        context,
        { transaction, deferNotify: true },
      );
      if (alongside) await alongside(transaction, locked);
      return message;
    },
  });
  if (decision.decision === 'ALLOW' && decision.persisted) {
    await conversationService.publishPersistedOutbound(
      decision.conversation || conversation,
      decision.persisted,
      context,
    );
  }
  return decision;
}
