import conversationExportService from '../conversationExport.service.js';
import { WELCOME_NODE_ID, COLLECT_EMAIL_NODE_ID, DEFAULT_INVALID_EMAIL_REPLY } from '../../constants/contact-email-flow.js';
import { shouldBlockGlobalMenuDuringEmailCapture } from '../email-collection-runtime.js';

async function resolveMenuCommand(engine, ctx) {
  if (shouldBlockGlobalMenuDuringEmailCapture(ctx.session?.currentNode, ctx.hasStoredEmail)) {
    const collectNode = engine._getNode(ctx.compiled, ctx.flow, COLLECT_EMAIL_NODE_ID);
    return {
      reply: collectNode?.message || DEFAULT_INVALID_EMAIL_REPLY,
      flowId: ctx.flow.id,
      currentNodeId: COLLECT_EMAIL_NODE_ID,
      variables: ctx.session?.variables || {},
    };
  }
  const menuNodeId = ctx.hasStoredEmail ? WELCOME_NODE_ID : ctx.flow.entryNode;
  const menuNode = engine._getNode(ctx.compiled, ctx.flow, menuNodeId);
  if (!menuNode) return null;
  return engine.processNode(
    ctx.userId,
    menuNode,
    ctx.compiled,
    ctx.flow,
    ctx.session?.variables || {},
    ctx.session,
    '',
    ctx.flowMode,
    ctx.perfContext,
    { resetHistory: true, skipHistoryPush: true, historyOverride: [] },
  );
}

async function resolveBackCommand(engine, ctx) {
  const history = Array.isArray(ctx.session?.history) ? [...ctx.session.history] : [];
  const previousNodeId = history.pop();
  const targetNodeId = previousNodeId || ctx.flow.entryNode;
  const backNode = engine._getNode(ctx.compiled, ctx.flow, targetNodeId);
  if (!backNode) return null;
  return engine.processNode(
    ctx.userId,
    backNode,
    ctx.compiled,
    ctx.flow,
    ctx.session?.variables || {},
    ctx.session,
    '',
    ctx.flowMode,
    ctx.perfContext,
    { skipHistoryPush: true, historyOverride: history },
  );
}

async function resolveHumanCommand(engine, ctx) {
  const humanNodeId = engine._resolveHumanNodeId(ctx.compiled, ctx.flow);
  if (humanNodeId) {
    const node = engine._getNode(ctx.compiled, ctx.flow, humanNodeId);
    if (node) {
      return engine.processNode(
        ctx.userId,
        node,
        ctx.compiled,
        ctx.flow,
        ctx.session?.variables || {},
        ctx.session,
        '',
        ctx.flowMode,
        ctx.perfContext,
        { skipHistoryPush: true },
      );
    }
  }
  await conversationExportService.exportFinalizedConversation(
    ctx.userId,
    'human_handoff',
    {
      flowId: ctx.flow.id,
      flowVersion: ctx.flow.version,
      reason: 'human_handoff',
      lastNodeId: ctx.session?.currentNode || null,
      requiresHuman: true,
    },
    ctx.perfContext,
  );
  return {
    reply: '🙌 Te vamos a derivar con una persona del equipo para que pueda ayudarte mejor.',
    flowId: ctx.flow.id,
    currentNodeId: 'human_handoff',
    variables: ctx.session?.variables || {},
    requiresHuman: true,
    terminalReason: 'human_handoff',
  };
}

const GLOBAL_COMMAND_RESOLVERS = Object.freeze({
  menu: resolveMenuCommand,
  back: resolveBackCommand,
  human: resolveHumanCommand,
});

/**
 * @param {object} engine
 * @param {object} ctx parámetros de comando global
 * @returns {Promise<object | null>}
 */
export async function resolveGlobalCommand(engine, ctx) {
  const command = ctx.globalCommand;
  if (typeof command !== 'string') return null;
  const resolver = Object.prototype.hasOwnProperty.call(GLOBAL_COMMAND_RESOLVERS, command)
    ? GLOBAL_COMMAND_RESOLVERS[command]
    : null;
  if (!resolver) return null;
  return resolver(engine, ctx);
}