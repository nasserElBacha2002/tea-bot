import sessionService from '../session.service.js';
import conversationTracker from '../conversationTracker.service.js';
import conversationExportService from '../conversationExport.service.js';
import { config } from '../../config.js';

function missingNodeResult(flow) {
  return {
    reply:
      'Tuvimos un problema al continuar la conversación. Enviá cualquier mensaje para empezar de nuevo.',
    flowId: flow.id,
    currentNodeId: null,
    variables: {},
  };
}

function captureVariables(node, variables, lastInput) {
  const currentVariables = { ...variables };
  if (node.type === 'capture' && node.variableName) {
    currentVariables[node.variableName] = lastInput;
  }
  return currentVariables;
}

async function persistNodeVisit(userId, node, session, currentVariables, options, perfContext) {
  await sessionService.updateSession(userId, {
    currentNode: node.id,
    variables: currentVariables,
    ...conversationTracker.buildNodeVisitPatch(session, node.id),
    __skipHistoryPush: Boolean(options.skipHistoryPush),
    __resetHistory: Boolean(options.resetHistory),
    __historyOverride: Array.isArray(options.historyOverride) ? options.historyOverride : undefined,
  }, perfContext);
}

async function followRedirectIfNeeded(engine, {
  userId,
  node,
  compiled,
  flow,
  currentVariables,
  flowMode,
  perfContext,
  options,
}) {
  if (!(node.type === 'redirect' && node.nextNode)) return null;
  const targetNode = engine._getNode(compiled, flow, node.nextNode);
  if (!targetNode) {
    console.warn(
      `[FlowEngine] redirect desde "${node.id}" apunta a nodo inexistente "${node.nextNode}".`,
    );
    await sessionService.resetSession(userId, perfContext);
    return missingNodeResult(flow);
  }
  const refreshedSession = sessionService.getSession(userId, perfContext);
  return engine.processNode(
    userId,
    targetNode,
    compiled,
    flow,
    currentVariables,
    refreshedSession,
    '',
    flowMode,
    perfContext,
    options,
  );
}

function terminalReasonOf(node) {
  if (node.isTerminal === true) return String(node.terminalReason || 'completed');
  if (node.type === 'end') return 'completed';
  return null;
}

async function exportAndResetIfTerminal(engine, {
  userId,
  node,
  flow,
  terminalReason,
  perfContext,
}) {
  if (terminalReason) {
    await conversationExportService.exportFinalizedConversation(
      userId,
      terminalReason,
      {
        flowId: flow.id,
        flowVersion: flow.version,
        reason: terminalReason,
        lastNodeId: node.id,
        requiresHuman: terminalReason === 'human_handoff' || terminalReason === 'fallback_handoff',
      },
      perfContext,
    );
  }
  if (config.exportInfoProvidedEvents && engine._isInformationalResolutionNode(node) && !terminalReason) {
    await conversationExportService.exportFinalizedConversation(
      userId,
      'info_provided',
      {
        flowId: flow.id,
        flowVersion: flow.version,
        reason: 'info_provided',
        lastNodeId: node.id,
        requiresHuman: false,
      },
      perfContext,
    );
  }
  const isHumanTerminal =
    terminalReason === 'human_handoff' || terminalReason === 'fallback_handoff';
  if (node.type === 'end' || (node.isTerminal === true && !isHumanTerminal)) {
    await sessionService.resetSession(userId, perfContext);
  }
  return isHumanTerminal;
}

/**
 * Lógica por tipo de nodo y actualización de sesión.
 * @param {object} engine
 * @param {{
 *   userId: string,
 *   node: object | null,
 *   compiled: object,
 *   flow: object,
 *   variables?: Record<string, unknown>,
 *   session?: object | null,
 *   lastInput?: string,
 *   flowMode?: string,
 *   perfContext?: object | null,
 *   options?: { skipHistoryPush?: boolean, resetHistory?: boolean, historyOverride?: unknown[] },
 * }} params
 */
export async function processFlowNode(engine, {
  userId,
  node,
  compiled,
  flow,
  variables = {},
  session = null,
  lastInput = '',
  flowMode = 'published',
  perfContext = null,
  options = {},
}) {
  if (!node) {
    console.warn(`[FlowEngine] processNode: siguiente nodo ausente (userId=${userId}).`);
    await sessionService.resetSession(userId, perfContext);
    return missingNodeResult(flow);
  }

  const currentVariables = captureVariables(node, variables, lastInput);
  await persistNodeVisit(userId, node, session, currentVariables, options, perfContext);

  const redirected = await followRedirectIfNeeded(engine, {
    userId,
    node,
    compiled,
    flow,
    currentVariables,
    flowMode,
    perfContext,
    options,
  });
  if (redirected) return redirected;

  if (node.type === 'message' && node.nextNode) {
    await sessionService.updateSession(userId, { currentNode: node.nextNode }, perfContext);
  }

  const terminalReason = terminalReasonOf(node);
  const isHumanTerminal = await exportAndResetIfTerminal(engine, {
    userId,
    node,
    flow,
    terminalReason,
    perfContext,
  });

  return {
    reply: node.message,
    flowId: flow.id,
    currentNodeId: node.id,
    variables: currentVariables,
    requiresHuman: isHumanTerminal,
    terminalReason: terminalReason || null,
  };
}
