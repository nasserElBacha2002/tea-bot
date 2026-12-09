import sessionService from './session.service.js';
import { normalizeFlowMatchText } from '../utils/flow-match-text.js';
import { parseEnumeratedMenuOptions } from '../utils/flow-menu-options.js';
import {
  buildNodeTransitionIndex,
  resolveIndexedTransition,
} from '../utils/flow-transition-index.js';
import { nowMs, roundMs } from '../utils/perf-timer.js';
import { resolveContactEmail } from './contact-email.service.js';
import { resolveFirstContactIncomingMessage } from './flow-engine/first-contact-bootstrap.js';
import { resolveExistingSessionIncomingMessage } from './flow-engine/existing-session.js';
import { processFlowNode } from './flow-engine/process-node.js';
import {
  resolveDraftFlow,
  resolvePublishedFlow,
  resolveSimulatorFlowOverride,
} from './flow-engine/flow-loader-resolution.js';
import { resolveGlobalCommand } from './flow-engine/global-command-resolver.js';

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
    const override = resolveSimulatorFlowOverride(session, perfContext, start);
    if (override) return override;
    if (flowMode === 'draft') return resolveDraftFlow(flowId, perfContext, start);
    return resolvePublishedFlow(flowId, perfContext, start);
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

  async _resolveGlobalCommand(params) {
    return resolveGlobalCommand(this, params);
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
