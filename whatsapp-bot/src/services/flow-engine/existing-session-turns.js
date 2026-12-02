import sessionService from '../session.service.js';
import conversationExportService from '../conversationExport.service.js';
import { detectGlobalCommand } from '../../utils/global-commands.js';
import { logPerf, nowMs, roundMs } from '../../utils/perf-timer.js';
import { WELCOME_NODE_ID } from '../../constants/contact-email-flow.js';
import {
  isEmailCollectionNode,
  tryHandleEmailCollectionInput,
} from '../email-collection-runtime.js';

const CANCEL_INPUTS = new Set(['salir', 'cancelar', 'terminar']);

export async function tryEmailCollectionTurn(engine, ctx) {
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

export async function tryCancelTurn(ctx) {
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

export async function tryGlobalCommandTurn(engine, ctx) {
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
