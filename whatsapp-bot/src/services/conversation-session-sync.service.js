import conversationRepository from '../repositories/conversation.repository.js';
import conversationSessionRepository from '../repositories/conversation-session.repository.js';
import sessionService from './session.service.js';
import flowLoader from '../utils/flow-loader.js';
import { currentInboundLease, withFencedWrite } from '../monitoring/inbound-lease.js';

/** @internal exported for unit tests */
export function buildSessionSyncPatch(memorySession, engineResult, conversation) {
  const flowId = engineResult.flowId || memorySession?.flowId || conversation.currentFlowId;
  const cacheVersion = flowId ? flowLoader.getCacheInfo(flowId)?.version : null;
  return {
    flowId,
    flowVersion:
      memorySession?.flowVersion
      || cacheVersion
      || engineResult.flowVersion
      || conversation.currentFlowVersion
      || null,
    currentNodeKey: engineResult.currentNodeId || memorySession?.currentNode || null,
    variablesJson: engineResult.variables || memorySession?.variables || {},
    historyJson: memorySession?.history || [],
    trackingJson: buildSessionTracking(memorySession),
  };
}

function buildSessionTracking(memorySession) {
  return {
    answers: memorySession?.answers || {},
    visitedNodes: memorySession?.visitedNodes || [],
    transitionTrail: memorySession?.transitionTrail || [],
    lastUserMessage: memorySession?.lastUserMessage || null,
    startedAt: memorySession?.startedAt || null,
  };
}

export async function getOrCreateActiveSession(conversation, flowContext = {}, options = {}) {
  if (!options.fenced && currentInboundLease()) {
    return withFencedWrite(null, (transaction) =>
      getOrCreateActiveSession(conversation, flowContext, { fenced: true, transaction }));
  }
  const transaction = options.transaction;
  let dbSession = await conversationSessionRepository.findActiveByConversationId(
    conversation.id,
    { transaction },
  );

  const flowId = flowContext.flowId || conversation.currentFlowId;
  const flowVersion = flowContext.flowVersion || conversation.currentFlowVersion || null;
  const currentNodeKey = flowContext.currentNodeKey || conversation.currentNodeKey || null;

  if (!dbSession) {
    dbSession = await conversationSessionRepository.createSession({
      conversationId: conversation.id,
      flowId: flowId || 'main-menu',
      flowVersion,
      currentNodeKey,
      variablesJson: flowContext.variables || {},
      historyJson: flowContext.history || [],
    }, { transaction });
    console.log(
      `[ConversationDB] session_created id=${dbSession.id} conversation=${conversation.id}`,
    );
    return { session: dbSession, created: true };
  }

  if (flowId && dbSession.flowId !== flowId) {
    await conversationSessionRepository.updateSession(dbSession.id, {
      status: 'ended',
      endedAt: new Date(),
    }, { transaction });
    dbSession = await conversationSessionRepository.createSession({
      conversationId: conversation.id,
      flowId,
      flowVersion,
      currentNodeKey,
      variablesJson: {},
      historyJson: [],
    }, { transaction });
    return { session: dbSession, created: true, replaced: true };
  }

  return { session: dbSession, created: false };
}

export async function syncSessionFromFlowEngine(conversation, dbSession, userId, engineResult, existingTransaction = null) {
  if (existingTransaction) {
    return syncSessionFromFlowEngineUnlocked(
      conversation,
      dbSession,
      userId,
      engineResult,
      existingTransaction,
    );
  }
  if (currentInboundLease()) {
    return withFencedWrite(null, (transaction) =>
      syncSessionFromFlowEngineUnlocked(conversation, dbSession, userId, engineResult, transaction));
  }
  return syncSessionFromFlowEngineUnlocked(conversation, dbSession, userId, engineResult, null);
}

export async function endActiveSessionsForConversation(conversationId) {
  return withFencedWrite(null, (transaction) =>
    conversationSessionRepository.endAllOpenForConversation(
      conversationId,
      new Date(),
      { transaction },
    ));
}

async function syncSessionFromFlowEngineUnlocked(conversation, dbSession, userId, engineResult, transaction) {
  const memorySession = sessionService.getSession(userId);
  const sync = buildSessionSyncPatch(memorySession, engineResult, conversation);
  const {
    flowId,
    flowVersion,
    currentNodeKey,
    variablesJson: variables,
    historyJson: history,
    trackingJson,
  } = sync;

  const updated = await conversationRepository.updateFlowPositionIfNoReentry(conversation.id, {
    currentFlowId: flowId,
    currentFlowVersion: flowVersion,
    currentNodeKey,
    lastMessageAt: new Date(),
  }, { transaction, fenced: Boolean(transaction) });
  if (!updated) {
    try {
      await sessionService.resetSession(userId);
    } catch (error) {
      // The sync already failed; a secondary runtime reset failure does not change that result.
      console.warn(
        `[ConversationDB] reentry_sync_reset_failed user=${userId} error=${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return null;
  }

  let activeSession = dbSession;
  await sessionService.bindConversationId(userId, updated.id);

  if (!activeSession) {
    const created = await getOrCreateActiveSession(updated, {
      flowId,
      flowVersion,
      currentNodeKey,
      variables,
      history,
    }, { fenced: true, transaction });
    activeSession = created.session;
  } else {
    activeSession = await conversationSessionRepository.updateSession(activeSession.id, {
      flowId,
      flowVersion,
      currentNodeKey,
      variablesJson: variables,
      historyJson: history,
      trackingJson,
    }, { transaction });
  }

  return activeSession;
}
