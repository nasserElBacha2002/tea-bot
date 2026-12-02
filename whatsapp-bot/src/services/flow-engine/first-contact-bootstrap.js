import flowLoader from '../../utils/flow-loader.js';
import sessionService from '../session.service.js';
import conversationTracker from '../conversationTracker.service.js';
import { detectGlobalCommand } from '../../utils/global-commands.js';
import { compileFlow } from '../../utils/compile-flow.js';
import { resolveInitialNodeId } from '../email-collection-runtime.js';
import { logPerf, nowMs, roundMs } from '../../utils/perf-timer.js';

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
  const flow = flowBundle.flow;
  const compiled = flowBundle.compiled;
  const startNodeId = resolveInitialNodeId(flow, hasStoredEmail);

  let session = await sessionService.createSession(
    userId,
    targetFlowId,
    startNodeId,
    {
      ...(useSnapshot ? { simulatorFlowOverride: flowSnapshot } : {}),
    },
    perfContext,
  );
  session = await conversationTracker.ensureSessionContext(userId, flow, session, perfContext);
  await sessionService.updateSession(
    userId,
    conversationTracker.buildMessagePatch(text),
    perfContext,
  );

  const openingCommand = detectGlobalCommand(rawText);
  if (openingCommand.type === 'human') {
    const globalResult = await engine._resolveGlobalCommand({
      globalCommand: 'human',
      userId,
      flow,
      compiled,
      session,
      flowMode,
      perfContext,
      hasStoredEmail,
    });
    if (globalResult) {
      perfContext?.add?.('globalCommand', 'human');
      perfContext?.add?.('firstContact', true);
      perfContext?.add?.('resolveIncomingMessageMs', roundMs(nowMs() - resolveStart));
      logPerf('flow_resolve', {
        flowId: flow.id,
        version: flow.version,
        nodeId: globalResult.currentNodeId,
        resolveMs: perfContext?.toJSON?.().resolveIncomingMessageMs,
        globalCommand: 'human',
        matched: 'first_contact_human',
      });
      return globalResult;
    }
  }

  const entryLookupStart = nowMs();
  const entryNode = engine._getNode(compiled, flow, startNodeId);
  perfContext?.add?.('entryNodeLookupMs', roundMs(nowMs() - entryLookupStart));
  if (!entryNode) {
    console.warn(
      `[FlowEngine] entryNode "${startNodeId}" no existe en flujo "${targetFlowId}".`,
    );
    throw new Error(
      `[FlowEngine] entryNode "${startNodeId}" no existe en el flujo "${targetFlowId}".`,
    );
  }

  if (entryNode.type === 'redirect') {
    perfContext?.add?.('wasRedirect', true);
    const result = await engine.processNode(
      userId,
      entryNode,
      compiled,
      flow,
      {},
      session,
      '',
      flowMode,
      perfContext,
    );
    perfContext?.add?.('resolveIncomingMessageMs', roundMs(nowMs() - resolveStart));
    return result;
  }

  const result = {
    reply: entryNode.message,
    flowId: session.flowId,
    currentNodeId: session.currentNode,
    variables: session.variables,
  };
  perfContext?.add?.('currentNodeId', session.currentNode);
  perfContext?.add?.('resolveIncomingMessageMs', roundMs(nowMs() - resolveStart));
  logPerf('flow_resolve', {
    flowId: flow.id,
    version: flow.version,
    nodeId: session.currentNode,
    resolveMs: perfContext?.toJSON?.().resolveIncomingMessageMs,
    globalCommand: null,
    matched: 'entry',
  });
  return result;
}