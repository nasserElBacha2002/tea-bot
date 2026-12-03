import conversationRepository from '../repositories/conversation.repository.js';
import conversationSessionRepository from '../repositories/conversation-session.repository.js';
import humanHandoffRepository from '../repositories/human-handoff.repository.js';
import conversationService from './conversation.service.js';
import humanHandoffService from './human-handoff.service.js';
import sessionService from './session.service.js';
import { notifyConversationMessageCreated, notifyConversationUpdated } from '../realtime/conversation-live.notify.js';
import { mapHumanHandoffPublic } from '../utils/conversation-inbox.mapper.js';
import { isConversationInHumanMode, isEngineHumanHandoffResult } from '../utils/handoff-detection.js';
import {
  displayNameForSimulatorStatus,
  ensureReady,
  findOrCreateSessionConversation,
  simulatorRuntimeUserId,
} from './simulator-conversation.service.js';

export async function syncDbSession(conversation, engineResult, flowVersion) {
  let dbSession = await conversationSessionRepository.findActiveByConversationId(
    conversation.id,
  );
  const flowId = engineResult.flowId || conversation.currentFlowId;
  const nodeKey = engineResult.currentNodeId ?? conversation.currentNodeKey;

  if (!dbSession) {
    const created = await conversationService.getOrCreateActiveSession(conversation, {
      flowId,
      flowVersion: flowVersion ?? conversation.currentFlowVersion,
      currentNodeKey: nodeKey,
    });
    dbSession = created.session;
  } else {
    dbSession = await conversationSessionRepository.updateSession(dbSession.id, {
      flowId,
      flowVersion: flowVersion ?? dbSession.flowVersion,
      currentNodeKey: nodeKey,
    });
  }
  return dbSession;
}

export async function notifyWithHandoff(conversation) {
  const handoff = await humanHandoffRepository.findLatestByConversationId(conversation.id);
  notifyConversationUpdated(conversation, {
    humanHandoff: mapHumanHandoffPublic(handoff),
  });
}

/**
 * Persiste respuesta del motor (y handoff) después de que el usuario ya fue guardado.
 */
export async function persistEngineResponseAfter({
  sessionId,
  engineResult,
  flowId,
  flowVersion = null,
  conversation: initialConversation = null,
  isStart = false,
}) {
  if (!(await ensureReady())) return null;

  const runtimeUserId = simulatorRuntimeUserId(sessionId);
  const memorySession = sessionService.getSession(runtimeUserId);
  const resolvedVersion =
    flowVersion ?? memorySession?.flowVersion ?? null;

  let conversation = initialConversation;
  let created = false;
  if (!conversation) {
    const row = await findOrCreateSessionConversation(sessionId, {
      flowId: engineResult?.flowId || flowId,
      flowVersion: resolvedVersion,
    });
    conversation = row.conversation;
    created = row.created;
  }

  const dbSession = await syncDbSession(conversation, engineResult, resolvedVersion);

  if (isEngineHumanHandoffResult(engineResult) && !isConversationInHumanMode(conversation)) {
    conversation = await persistEngineHandoff({
      conversation,
      dbSession,
      engineResult,
      runtimeUserId,
      memorySession,
      flowId,
      resolvedVersion,
      sessionId,
    });
  } else if (isConversationInHumanMode(conversation)) {
    conversation = await conversationRepository.updateConversation(conversation.id, {
      displayName: displayNameForSimulatorStatus(conversation.status),
      currentNodeKey: engineResult.currentNodeId ?? conversation.currentNodeKey,
      lastMessageAt: new Date(),
    });
    await notifyWithHandoff(conversation);
  } else {
    conversation = await persistBotResponse({ conversation, created, engineResult, flowId, resolvedVersion, sessionId });
  }

  if (created && isStart && !engineResult.reply?.trim()) {
    notifyConversationUpdated(conversation);
  }

  return { conversationId: conversation.id, created };
}

async function persistEngineHandoff({
  conversation,
  dbSession,
  engineResult,
  runtimeUserId,
  memorySession,
  flowId,
  resolvedVersion,
  sessionId,
}) {
  const handoffResult = await humanHandoffService.processEngineHandoff(
    { conversation, dbSession },
    engineResult,
    { userId: runtimeUserId, flowId: engineResult.flowId || flowId, text: '' },
    { memorySession },
  );
  conversation = handoffResult.conversation;

  if (engineResult.reply?.trim()) {
    const botMsg = await conversationService.persistOutboundBotMessage(
      conversation,
      engineResult.reply,
      {
        generatedBy: 'simulator',
        flowId: engineResult.flowId,
        flowVersion: resolvedVersion,
        nodeKey: engineResult.currentNodeId,
        metadataExtra: { sessionId, event: 'human_handoff' },
      },
    );
    conversation = await conversationService.reloadConversation(conversation);
    notifyConversationMessageCreated(conversation, botMsg, {
      humanHandoff: mapHumanHandoffPublic(handoffResult.handoff),
    });
  } else {
    await notifyWithHandoff(conversation);
  }
  return conversation;
}

async function persistBotResponse({ conversation, created, engineResult, flowId, resolvedVersion, sessionId }) {
  conversation = await conversationRepository.updateConversation(conversation.id, {
    status: 'bot',
    currentFlowId: engineResult.flowId || flowId,
    currentFlowVersion: resolvedVersion,
    currentNodeKey: engineResult.currentNodeId,
    displayName: displayNameForSimulatorStatus('bot'),
    lastMessageAt: new Date(),
  });

  if (engineResult.reply?.trim()) {
    const botMsg = await conversationService.persistOutboundBotMessage(
      conversation,
      engineResult.reply,
      {
        generatedBy: 'simulator',
        flowId: engineResult.flowId,
        flowVersion: resolvedVersion,
        nodeKey: engineResult.currentNodeId,
        metadataExtra: { sessionId },
      },
    );
    conversation = await conversationService.reloadConversation(conversation);
    notifyConversationMessageCreated(conversation, botMsg);
  } else if (!created) {
    notifyConversationUpdated(conversation);
  }
  return conversation;
}
