import flowDocumentService from './flow-document.service.js';
import compositeFlowLoader from '../loaders/composite-flow-loader.js';
import flowLoader from '../utils/flow-loader.js';
import sessionService from './session.service.js';
import conversationExportService from './conversationExport.service.js';
import { compileFlow } from '../utils/compile-flow.js';
import { normalizeFlowMatchText } from '../utils/flow-match-text.js';
import { parseEnumeratedMenuOptions } from '../utils/flow-menu-options.js';
import {
  buildNodeTransitionIndex,
  resolveIndexedTransition,
} from '../utils/flow-transition-index.js';
import { nowMs, roundMs } from '../utils/perf-timer.js';
import { WELCOME_NODE_ID, COLLECT_EMAIL_NODE_ID, DEFAULT_INVALID_EMAIL_REPLY } from '../constants/contact-email-flow.js';
import { resolveContactEmail } from './contact-email.service.js';
import {
  shouldBlockGlobalMenuDuringEmailCapture,
} from './email-collection-runtime.js';
import { resolveFirstContactIncomingMessage } from './flow-engine/first-contact-bootstrap.js';
import { resolveExistingSessionIncomingMessage } from './flow-engine/existing-session.js';
import { processFlowNode } from './flow-engine/process-node.js';

export class FlowEngine {
  /**
   * Procesa el mensaje entrante y determina la siguiente respuesta y estado.
   * @param {import('../types/flow-resolve.js').ResolveIncomingMessageParams} params
   * @returns {Promise<object>}
   */
  async resolveIncomingMessage({
    userId,
    text,
    flowMode = 'published',
    flowId: explicitFlowId,
    flowSnapshot,
    perfContext = null,
    conversationContext = null,
    inboundEventAt = null,
  }) {
    const resolveStart = nowMs();
    const rawText = (text || '').trim();
    const input = normalizeFlowMatchText(rawText);
    const hasStoredEmail = conversationContext
      ? Boolean(await resolveContactEmail(conversationContext))
      : false;
    let session = sessionService.getSession(userId, perfContext);

    if (!session) {
      return resolveFirstContactIncomingMessage(this, {
        userId,
        text,
        rawText,
        flowMode,
        explicitFlowId,
        flowSnapshot,
        perfContext,
        hasStoredEmail,
        resolveStart,
      });
    }

    return resolveExistingSessionIncomingMessage(this, {
      userId,
      text,
      rawText,
      input,
      flowMode,
      explicitFlowId,
      flowSnapshot,
      perfContext,
      conversationContext,
      inboundEventAt,
      hasStoredEmail,
      resolveStart,
      session,
    });
  }

  /**
   * Resuelve un flujo según el modo solicitado.
   */
  async getFlow(flowId, flowMode, session = null, perfContext = null) {
    const start = nowMs();
    if (session?.simulatorFlowOverride) {
      perfContext?.add?.('flowSource', 'session_override');
      perfContext?.add?.('flowCacheHit', true);
      perfContext?.add?.('getFlowMs', roundMs(nowMs() - start));
      const override = session.simulatorFlowOverride;
      return {
        flow: override,
        compiled: compileFlow(override),
      };
    }
    if (flowMode === 'draft') {
      const draft = await flowDocumentService.getDraft(flowId);
      if (!draft) throw new Error(`[FlowEngine] Draft "${flowId}" no encontrado en DB.`);
      perfContext?.add?.('flowSource', 'draft_repo');
      perfContext?.add?.('flowCacheHit', false);
      perfContext?.add?.('getFlowMs', roundMs(nowMs() - start));
      return {
        flow: draft,
        compiled: compileFlow(draft),
      };
    }

    // Por defecto usamos el Loader (que cachea los published)
    const hasCache = flowLoader.hasFlow(flowId);
    const published = await flowLoader.getFlow(flowId);
    if (!published) {
      // Intento final desde repo por si el loader no refrescó
      const loaded = await compositeFlowLoader.loadActivePublished(flowId);
      if (!loaded?.flow) throw new Error(`[FlowEngine] Published "${flowId}" no encontrado.`);
      perfContext?.add?.('flowSource', `published_${loaded.source?.storage || 'fallback'}`);
      perfContext?.add?.('flowCacheHit', false);
      perfContext?.add?.('getFlowMs', roundMs(nowMs() - start));
      return {
        flow: loaded.flow,
        compiled: compileFlow(loaded.flow),
      };
    }
    perfContext?.add?.('flowSource', 'published_loader_cache');
    perfContext?.add?.('flowCacheHit', hasCache);
    perfContext?.add?.('getFlowMs', roundMs(nowMs() - start));
    return {
      flow: published,
      compiled: flowLoader.getCompiledFlow(flowId) || compileFlow(published),
    };
  }

  /**
   * Procesa la lógica específica de cada tipo de nodo y actualiza la sesión.
   */
  async processNode(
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
  ) {
    return processFlowNode(this, {
      userId,
      node,
      compiled,
      flow,
      variables,
      session,
      lastInput,
      flowMode,
      perfContext,
      options,
    });
  }

  /**
   * Evalúa las reglas de transición con la prioridad establecida:
   * 1. match
   * 2. matchAny
   * 3. matchIncludes
   * 4. default
   */
  evaluateTransitions(node, input, fallbackNodeId) {
    return this.evaluateTransitionsDetailed(node, input, fallbackNodeId).nextNodeId;
  }

  evaluateTransitionsDetailed(node, input, fallbackNodeId) {
    if (!node) {
      return resolveIndexedTransition(null, null, '', fallbackNodeId);
    }
    const index = buildNodeTransitionIndex(node);
    return resolveIndexedTransition(node, index, normalizeFlowMatchText(input), fallbackNodeId);
  }

  evaluateCompiledTransitionsDetailed(compiled, nodeId, input, fallbackNodeId) {
    const node = compiled.nodesById.get(nodeId);
    if (!node) {
      return resolveIndexedTransition(null, null, '', fallbackNodeId);
    }
    const index = compiled.transitionIndexByNodeId?.get(nodeId) || buildNodeTransitionIndex(node);
    return resolveIndexedTransition(node, index, normalizeFlowMatchText(input), fallbackNodeId);
  }

  _shouldExplainUnmatched(node, evaluation, flow) {
    if (!node || !evaluation) return false;
    if (node.type === 'capture' || node.type === 'redirect' || node.type === 'end') return false;
    if (flow?.fallbackNode && node.id === flow.fallbackNode) return false;
    if (parseEnumeratedMenuOptions(node.message).length === 0) return false;
    if (
      evaluation.reason === 'ambiguous_exact'
      || evaluation.reason === 'ambiguous_label'
      || evaluation.reason === 'ambiguous_include'
    ) {
      return true;
    }
    return (evaluation.reason === 'default' || evaluation.reason === 'stay_on_node')
      && evaluation.nextNodeId === node.id;
  }

  async _resolveGlobalCommand({
    globalCommand,
    userId,
    flow,
    compiled,
    session,
    flowMode,
    perfContext,
    hasStoredEmail = false,
  }) {
    if (globalCommand === 'menu') {
      if (shouldBlockGlobalMenuDuringEmailCapture(session?.currentNode, hasStoredEmail)) {
        const collectNode = this._getNode(compiled, flow, COLLECT_EMAIL_NODE_ID);
        return {
          reply: collectNode?.message || DEFAULT_INVALID_EMAIL_REPLY,
          flowId: flow.id,
          currentNodeId: COLLECT_EMAIL_NODE_ID,
          variables: session?.variables || {},
        };
      }
      const menuNodeId = hasStoredEmail ? WELCOME_NODE_ID : flow.entryNode;
      const menuNode = this._getNode(compiled, flow, menuNodeId);
      if (!menuNode) return null;
      const baseVariables = session?.variables || {};
      return this.processNode(
        userId,
        menuNode,
        compiled,
        flow,
        baseVariables,
        session,
        '',
        flowMode,
        perfContext,
        { resetHistory: true, skipHistoryPush: true, historyOverride: [] }
      );
    }

    if (globalCommand === 'back') {
      const history = Array.isArray(session?.history) ? [...session.history] : [];
      const previousNodeId = history.pop();
      const targetNodeId = previousNodeId || flow.entryNode;
      const backNode = this._getNode(compiled, flow, targetNodeId);
      if (!backNode) return null;
      return this.processNode(
        userId,
        backNode,
        compiled,
        flow,
        session?.variables || {},
        session,
        '',
        flowMode,
        perfContext,
        { skipHistoryPush: true, historyOverride: history }
      );
    }

    if (globalCommand === 'human') {
      const humanNodeId = this._resolveHumanNodeId(compiled, flow);
      if (humanNodeId) {
        const node = this._getNode(compiled, flow, humanNodeId);
        if (node) {
          return this.processNode(
            userId,
            node,
            compiled,
            flow,
            session?.variables || {},
            session,
            '',
            flowMode,
            perfContext,
            { skipHistoryPush: true }
          );
        }
      }
      await conversationExportService.exportFinalizedConversation(
        userId,
        'human_handoff',
        {
          flowId: flow.id,
          flowVersion: flow.version,
          reason: 'human_handoff',
          lastNodeId: session?.currentNode || null,
          requiresHuman: true,
        },
        perfContext
      );
      return {
        reply: '🙌 Te vamos a derivar con una persona del equipo para que pueda ayudarte mejor.',
        flowId: flow.id,
        currentNodeId: 'human_handoff',
        variables: session?.variables || {},
        requiresHuman: true,
        terminalReason: 'human_handoff',
      };
    }
    return null;
  }

  _resolveHumanNodeId(compiled, flow) {
    if (compiled?.globalCommandEntryByType?.get('human')) {
      return compiled.globalCommandEntryByType.get('human');
    }
    const candidates = ['human_handoff', 'humano', 'asesor', 'representante'];
    for (const candidate of candidates) {
      if (this._getNode(compiled, flow, candidate)) return candidate;
    }
    return null;
  }

  _getNode(compiled, flow, nodeId) {
    if (!nodeId) return null;
    if (compiled?.nodesById?.has(nodeId)) return compiled.nodesById.get(nodeId);
    return flow.nodes.find((n) => n.id === nodeId) || null;
  }

  _transitionStats(node) {
    const transitions = Array.isArray(node?.transitions) ? node.transitions : [];
    let valueCount = 0;
    for (const trans of transitions) {
      const value = trans?.value;
      if (Array.isArray(value)) valueCount += value.length;
      else if (typeof value === 'string') valueCount += 1;
    }
    return {
      transitionCount: transitions.length,
      valueCount,
    };
  }

  _isInformationalResolutionNode(node) {
    if (!node || node.type !== 'message') return false;
    if (node.isInformational === true) return true;
    if (String(node.exportStatus || '').trim().toLowerCase() === 'info_provided') return true;
    if (String(node.track?.exportStatus || '').trim().toLowerCase() === 'info_provided') return true;
    const message = String(node.message || '');
    return message.includes('✅ *Información solicitada*');
  }
}

const flowEngine = new FlowEngine();
export default flowEngine;
