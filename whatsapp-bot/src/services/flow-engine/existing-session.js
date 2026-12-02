import sessionService from '../session.service.js';
import conversationTracker from '../conversationTracker.service.js';
import conversationExportService from '../conversationExport.service.js';
import { detectGlobalCommand } from '../../utils/global-commands.js';
import { formatUnmatchedMenuReply } from '../../utils/flow-menu-options.js';
import { logPerf, nowMs, roundMs } from '../../utils/perf-timer.js';
import { WELCOME_NODE_ID } from '../../constants/contact-email-flow.js';
import {
  isEmailCollectionNode,
  tryHandleEmailCollectionInput,
} from '../email-collection-runtime.js';

const CANCEL_INPUTS = new Set(['salir', 'cancelar', 'terminar']);

async function loadExistingSessionContext(engine, ctx) {
  let session = ctx.session;
  const flowBundle = await engine.getFlow(session.flowId, ctx.flowMode, session, ctx.perfContext);
  session = await conversationTracker.ensureSessionContext(
    ctx.userId,
    flowBundle.flow,
    session,
    ctx.perfContext,
  );
  await sessionService.updateSession(
    ctx.userId,
    conversationTracker.buildMessagePatch(ctx.text),
    ctx.perfContext,
  );
  session = sessionService.getSession(ctx.userId, ctx.perfContext) || session;
  const nodeLookupStart = nowMs();
  const currentNodeId = session.currentNode || session.nodeId;
  const currentNode = engine._getNode(flowBundle.compiled, flowBundle.flow, currentNodeId);
  ctx.perfContext?.add?.('currentNodeLookupMs', roundMs(nowMs() - nodeLookupStart));
  return { session, flow: flowBundle.flow, compiled: flowBundle.compiled, currentNode };
}

async function restartCorruptSession(engine, ctx) {
  console.warn(
    `[FlowEngine] Sesión corrupta: nodo "${ctx.session.currentNode}" inexistente en "${ctx.session.flowId}". Reiniciando conversación.`,
  );
  await sessionService.resetSession(ctx.userId, ctx.perfContext);
  return engine.resolveIncomingMessage({
    userId: ctx.userId,
    text: ctx.text,
    flowMode: ctx.flowMode,
    flowId: ctx.explicitFlowId,
    flowSnapshot: ctx.flowSnapshot,
    perfContext: ctx.perfContext,
    conversationContext: ctx.conversationContext,
  });
}

async function tryEmailCollectionTurn(engine, ctx) {
  if (ctx.hasStoredEmail || !isEmailCollectionNode(ctx.currentNode.id)) return null;
  const emailResult = await tryHandleEmailCollectionInput({
    rawText: ctx.rawText,
    conversation: ctx.conversationContext,
    collectEmailNode: ctx.currentNode,
    welcomeNode: engine._getNode(ctx.compiled, ctx.flow, WELCOME_NODE_ID),
    inboundEventAt: ctx.inboundEventAt,
    messageCreatedAt: ctx.inboundEventAt,
  });
  if (!emailResult) return null;
  await sessionService.updateSession(ctx.userId, {
    currentNode: emailResult.currentNodeId,
    variables: { ...(ctx.session.variables || {}), ...emailResult.variables },
  }, ctx.perfContext);
  const session = sessionService.getSession(ctx.userId, ctx.perfContext) || ctx.session;
  ctx.perfContext?.add?.('resolveIncomingMessageMs', roundMs(nowMs() - ctx.resolveStart));
  return {
    reply: emailResult.reply,
    flowId: ctx.flow.id,
    currentNodeId: emailResult.currentNodeId,
    variables: { ...(session.variables || {}), ...emailResult.variables },
    emailSaved: emailResult.emailSaved,
  };
}

async function tryCancelTurn(ctx) {
  if (!CANCEL_INPUTS.has(ctx.input)) return null;
  await conversationExportService.exportFinalizedConversation(
    ctx.userId,
    'cancelled_by_user',
    {
      flowId: ctx.flow.id,
      flowVersion: ctx.flow.version,
      reason: 'cancelled_by_user',
      lastNodeId: ctx.currentNode.id,
    },
    ctx.perfContext,
  );
  await sessionService.resetSession(ctx.userId, ctx.perfContext);
  return {
    reply: 'Perfecto, cerramos la conversación por ahora. Si querés volver, escribinos cuando quieras.',
    flowId: ctx.flow.id,
    currentNodeId: null,
    variables: {},
  };
}

async function tryGlobalCommandTurn(engine, ctx) {
  const globalCommand = detectGlobalCommand(ctx.rawText);
  if (!globalCommand.type) return null;
  const globalResult = await engine._resolveGlobalCommand({
    globalCommand: globalCommand.type,
    userId: ctx.userId,
    flow: ctx.flow,
    compiled: ctx.compiled,
    session: ctx.session,
    flowMode: ctx.flowMode,
    perfContext: ctx.perfContext,
    hasStoredEmail: ctx.hasStoredEmail,
  });
  if (!globalResult) return null;
  ctx.perfContext?.add?.('globalCommand', globalCommand.type);
  ctx.perfContext?.add?.('resolveIncomingMessageMs', roundMs(nowMs() - ctx.resolveStart));
  logPerf('flow_resolve', {
    flowId: ctx.flow.id,
    version: ctx.flow.version,
    nodeId: globalResult.currentNodeId,
    resolveMs: ctx.perfContext?.toJSON?.().resolveIncomingMessageMs,
    globalCommand: globalCommand.type,
    matched: 'global',
  });
  return globalResult;
}

async function applyMatchedTransitionPatches(ctx, transitionEval, nextNodeId, nextNode) {
  let session = ctx.session;
  if (transitionEval.matchedTransition?.track) {
    const trackedPatch = conversationTracker.buildTrackingPatch(session, transitionEval.matchedTransition);
    if (Object.keys(trackedPatch).length > 0) {
      await sessionService.updateSession(ctx.userId, trackedPatch, ctx.perfContext);
      session = sessionService.getSession(ctx.userId, ctx.perfContext) || session;
    }
  }
  if (transitionEval.usedFallback) {
    await sessionService.updateSession(
      ctx.userId,
      conversationTracker.buildFallbackPatch(session),
      ctx.perfContext,
    );
    session = sessionService.getSession(ctx.userId, ctx.perfContext) || session;
  }
  if (transitionEval.matchedTransition && nextNodeId) {
    const nextNodeLabel = nextNode
      ? (nextNode.label || nextNode.trackingLabel || nextNode.title || nextNode.name || '')
      : '';
    const transitionTrailPatch = conversationTracker.buildTransitionTrailPatch(
      session,
      ctx.currentNode.id,
      nextNodeId,
      transitionEval.matchedTransition,
      nextNodeLabel,
    );
    if (Object.keys(transitionTrailPatch).length > 0) {
      await sessionService.updateSession(ctx.userId, transitionTrailPatch, ctx.perfContext);
      session = sessionService.getSession(ctx.userId, ctx.perfContext) || session;
    }
  }
  return session;
}

function buildTransitionEval(engine, ctx) {
  const transitionStats = engine._transitionStats(ctx.currentNode);
  let transitionEval = ctx.compiled
    ? engine.evaluateCompiledTransitionsDetailed(
      ctx.compiled,
      ctx.currentNode.id,
      ctx.input,
      ctx.flow.fallbackNode,
    )
    : engine.evaluateTransitionsDetailed(ctx.currentNode, ctx.input, ctx.flow.fallbackNode);
  const explainUnmatched = engine._shouldExplainUnmatched(ctx.currentNode, transitionEval, ctx.flow);
  const turnVariables = { ...(ctx.session.variables || {}) };
  if (explainUnmatched) {
    transitionEval = {
      nextNodeId: ctx.currentNode.id,
      reason: transitionEval.reason === 'default' || transitionEval.reason === 'stay_on_node'
        ? 'unmatched_option'
        : transitionEval.reason,
      usedFallback: false,
      matchedTransition: null,
    };
    turnVariables.unmatchedOptionCount = Number(turnVariables.unmatchedOptionCount || 0) + 1;
  } else if (transitionEval.nextNodeId && transitionEval.nextNodeId !== ctx.currentNode.id) {
    delete turnVariables.unmatchedOptionCount;
  }
  return { transitionEval, explainUnmatched, turnVariables, transitionStats };
}

function recordTransitionPerf(ctx, transitionEval, transitionStats, nextNodeId, transitionStart) {
  ctx.perfContext?.add?.('transitionEvalMs', roundMs(nowMs() - transitionStart));
  ctx.perfContext?.add?.('currentNodeId', ctx.currentNode.id);
  ctx.perfContext?.add?.('nextNodeId', nextNodeId);
  ctx.perfContext?.add?.('transitionType', transitionEval.reason);
  ctx.perfContext?.add?.('transitionCount', transitionStats.transitionCount);
  ctx.perfContext?.add?.('transitionValuesCount', transitionStats.valueCount);
  ctx.perfContext?.add?.('fellBack', transitionEval.usedFallback);
}

function applyUnmatchedMenuReply(engine, ctx, result, turnVariables, explainUnmatched) {
  if (!explainUnmatched) return;
  result.reply = formatUnmatchedMenuReply(
    ctx.currentNode,
    turnVariables.unmatchedOptionCount,
    Boolean(engine._resolveHumanNodeId(ctx.compiled, ctx.flow)),
  );
  result.unmatchedOption = true;
}

async function processMatchedTurn(engine, ctx) {
  const transitionStart = nowMs();
  const { transitionEval, explainUnmatched, turnVariables, transitionStats } = buildTransitionEval(engine, ctx);
  const nextNodeId = transitionEval.nextNodeId;
  recordTransitionPerf(ctx, transitionEval, transitionStats, nextNodeId, transitionStart);

  const nextLookupStart = nowMs();
  const nextNode = engine._getNode(ctx.compiled, ctx.flow, nextNodeId);
  ctx.perfContext?.add?.('nextNodeLookupMs', roundMs(nowMs() - nextLookupStart));
  const session = await applyMatchedTransitionPatches(ctx, transitionEval, nextNodeId, nextNode);

  const result = await engine.processNode(
    ctx.userId,
    nextNode,
    ctx.compiled,
    ctx.flow,
    turnVariables,
    session,
    ctx.rawText,
    ctx.flowMode,
    ctx.perfContext,
  );
  applyUnmatchedMenuReply(engine, ctx, result, turnVariables, explainUnmatched);
  ctx.perfContext?.add?.('resolveIncomingMessageMs', roundMs(nowMs() - ctx.resolveStart));
  logPerf('flow_resolve', {
    flowId: ctx.flow.id,
    version: ctx.flow.version,
    nodeId: result.currentNodeId,
    resolveMs: ctx.perfContext?.toJSON?.().resolveIncomingMessageMs,
    globalCommand: ctx.perfContext?.toJSON?.().globalCommand || null,
    matched: transitionEval.reason,
  });
  return result;
}

/**
 * Camino con sesión existente: nodo actual, cancelación, comando global y transiciones.
 * @param {object} engine
 */
export async function resolveExistingSessionIncomingMessage(engine, inputCtx) {
  const loaded = await loadExistingSessionContext(engine, inputCtx);
  const ctx = { ...inputCtx, ...loaded };
  if (!ctx.currentNode) return restartCorruptSession(engine, ctx);
  return await tryEmailCollectionTurn(engine, ctx)
    || await tryCancelTurn(ctx)
    || await tryGlobalCommandTurn(engine, ctx)
    || processMatchedTurn(engine, ctx);
}
