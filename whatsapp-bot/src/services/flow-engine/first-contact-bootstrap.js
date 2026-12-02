import flowLoader from '../../utils/flow-loader.js';
import sessionService from '../session.service.js';
import conversationTracker from '../conversationTracker.service.js';
import { detectGlobalCommand } from '../../utils/global-commands.js';
import { compileFlow } from '../../utils/compile-flow.js';
import { resolveInitialNodeId } from '../email-collection-runtime.js';
import { logPerf, nowMs, roundMs } from '../../utils/perf-timer.js';

async function loadFirstContactFlow(engine, {
  explicitFlowId,
  flowSnapshot,
  flowMode,
  perfContext,
}) {
  const targetFlowId = explicitFlowId || flowLoader.getDefaultFlowId();
  const useSnapshot =
    flowSnapshot
    && typeof flowSnapshot === 'object'
    && flowSnapshot.id === targetFlowId
    && Array.isArray(flowSnapshot.nodes);
  const flowBundle = useSnapshot
    ? {
      flow: flowSnapshot,
      compiled: compileFlow(flowSnapshot),
      flowSource: 'snapshot',
      flowCacheHit: true,
    }
    : await engine.getFlow(targetFlowId, flowMode, null, perfContext);
  return { targetFlowId, useSnapshot, flow: flowBundle.flow, compiled: flowBundle.compiled };
}

async function tryOpeningHumanCommand(engine, ctx) {
  const openingCommand = detectGlobalCommand(ctx.rawText);
  if (openingCommand.type !== 'human') return null;
  const globalResult = await engine._resolveGlobalCommand({
    globalCommand: 'human',
    userId: ctx.userId,
    flow: ctx.flow,
    compiled: ctx.compiled,
    session: ctx.session,
    flowMode: ctx.flowMode,
    perfContext: ctx.perfContext,
    hasStoredEmail: ctx.hasStoredEmail,
  });
  if (!globalResult) return null;
  ctx.perfContext?.add?.('globalCommand', 'human');
  ctx.perfContext?.add?.('firstContact', true);
  ctx.perfContext?.add?.('resolveIncomingMessageMs', roundMs(nowMs() - ctx.resolveStart));
  logPerf('flow_resolve', {
    flowId: ctx.flow.id,
    version: ctx.flow.version,
    nodeId: globalResult.currentNodeId,
    resolveMs: ctx.perfContext?.toJSON?.().resolveIncomingMessageMs,
    globalCommand: 'human',
    matched: 'first_contact_human',
  });
  return globalResult;
}

async function deliverEntryNode(engine, ctx) {
  const entryLookupStart = nowMs();
  const entryNode = engine._getNode(ctx.compiled, ctx.flow, ctx.startNodeId);
  ctx.perfContext?.add?.('entryNodeLookupMs', roundMs(nowMs() - entryLookupStart));
  if (!entryNode) {
    console.warn(
      `[FlowEngine] entryNode "${ctx.startNodeId}" no existe en flujo "${ctx.targetFlowId}".`,
    );
    throw new Error(
      `[FlowEngine] entryNode "${ctx.startNodeId}" no existe en el flujo "${ctx.targetFlowId}".`,
    );
  }
  if (entryNode.type === 'redirect') {
    ctx.perfContext?.add?.('wasRedirect', true);
    const result = await engine.processNode(
      ctx.userId,
      entryNode,
      ctx.compiled,
      ctx.flow,
      {},
      ctx.session,
      '',
      ctx.flowMode,
      ctx.perfContext,
    );
    ctx.perfContext?.add?.('resolveIncomingMessageMs', roundMs(nowMs() - ctx.resolveStart));
    return result;
  }
  const result = {
    reply: entryNode.message,
    flowId: ctx.session.flowId,
    currentNodeId: ctx.session.currentNode,
    variables: ctx.session.variables,
  };
  ctx.perfContext?.add?.('currentNodeId', ctx.session.currentNode);
  ctx.perfContext?.add?.('resolveIncomingMessageMs', roundMs(nowMs() - ctx.resolveStart));
  logPerf('flow_resolve', {
    flowId: ctx.flow.id,
    version: ctx.flow.version,
    nodeId: ctx.session.currentNode,
    resolveMs: ctx.perfContext?.toJSON?.().resolveIncomingMessageMs,
    globalCommand: null,
    matched: 'entry',
  });
  return result;
}

/**
 * Primera interacción sin sesión: crea sesión, comando humano global o mensaje de entry.
 * @param {object} engine
 */
export async function resolveFirstContactIncomingMessage(engine, {
  userId,
  text,
  rawText,
  flowMode,
  explicitFlowId,
  flowSnapshot,
  perfContext,
  hasStoredEmail,
  resolveStart,
}) {
  const loaded = await loadFirstContactFlow(engine, {
    explicitFlowId,
    flowSnapshot,
    flowMode,
    perfContext,
  });
  const startNodeId = resolveInitialNodeId(loaded.flow, hasStoredEmail);
  let session = await sessionService.createSession(
    userId,
    loaded.targetFlowId,
    startNodeId,
    {
      ...(loaded.useSnapshot ? { simulatorFlowOverride: flowSnapshot } : {}),
    },
    perfContext,
  );
  session = await conversationTracker.ensureSessionContext(userId, loaded.flow, session, perfContext);
  await sessionService.updateSession(
    userId,
    conversationTracker.buildMessagePatch(text),
    perfContext,
  );
  const ctx = {
    userId,
    rawText,
    flowMode,
    perfContext,
    hasStoredEmail,
    resolveStart,
    session,
    startNodeId,
    ...loaded,
  };
  return await tryOpeningHumanCommand(engine, ctx) || deliverEntryNode(engine, ctx);
}
