import type { Flow, FlowNode, FlowTransition } from '../../types/flow.types';
import type {
  ConversationResponse,
  ConversationStep,
  ConversationViewModel,
} from './conversationViewModel';
import { createResponseUiId } from './conversationViewModel';

export function humanizeNodeId(id: string): string {
  return id
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase())
    .trim() || 'Paso';
}

function sortTransitionIndex(a: FlowTransition, b: FlowTransition, ai: number, bi: number): number {
  const pa = a.priority ?? Number.MAX_SAFE_INTEGER;
  const pb = b.priority ?? Number.MAX_SAFE_INTEGER;
  if (pa !== pb) return pa - pb;
  return ai - bi;
}

type ResponseBase = Omit<ConversationResponse, 'kind' | 'values'>;

const TRANSITION_RESPONSE: Record<string, (t: FlowTransition, base: ResponseBase) => ConversationResponse | null> = {
  match(t, base) {
    let matchValue: string | null = null;
    if (typeof t.value === 'string') matchValue = t.value;
    else if (typeof t.value === 'number' || typeof t.value === 'boolean') matchValue = String(t.value);
    if (matchValue === null) return null;
    return { ...base, kind: 'exact', values: [matchValue] };
  },
  matchAny(t, base) {
    if (!Array.isArray(t.value)) return null;
    return { ...base, kind: 'anyOf', values: t.value.map(v => String(v)) };
  },
  default(_t, base) {
    return { ...base, kind: 'fallback', values: [] };
  },
};

function mapTransitionToResponse(
  t: FlowTransition,
  stepInternalId: string,
  index: number
): { response: ConversationResponse | null; preserved: boolean } {
  const next = t.nextNode;
  if (!next) return { response: null, preserved: false };

  const base: ResponseBase = {
    uiId: createResponseUiId(stepInternalId, index),
    destinationStepId: next,
    displayOrder: index,
    enginePriority: t.priority,
  };
  const build = t.type ? TRANSITION_RESPONSE[t.type] : undefined;
  const typed = build?.(t, base) ?? null;
  if (typed) return { response: typed, preserved: false };
  const legacyDefault = (t as FlowTransition & { default?: boolean }).default === true;
  if (legacyDefault) return { response: TRANSITION_RESPONSE.default(t, base), preserved: false };
  return { response: null, preserved: true };
}

function nodeToStep(node: FlowNode, nodeIndex: number): ConversationStep {
  const transitions = [...(node.transitions ?? [])];
  const indexed = transitions.map((t, i) => ({ t, i }));
  indexed.sort((a, b) => sortTransitionIndex(a.t, b.t, a.i, b.i));

  const responses: ConversationResponse[] = [];
  const preserved: FlowTransition[] = [];

  indexed.forEach(({ t }, order) => {
    const { response, preserved: pres } = mapTransitionToResponse(t, node.id, order);
    if (response) responses.push(response);
    else if (pres) {
      preserved.push(t);
    }
  });

  const hasTransitions = (node.transitions?.length ?? 0) > 0;
  const meta: ConversationStep['metadata'] = {
    nodeType: node.type,
    variableName: node.variableName,
    position: node.ui?.position ?? { x: 80 + (nodeIndex % 3) * 280, y: 80 + Math.floor(nodeIndex / 3) * 180 },
    collapsed: node.ui?.collapsed,
    layoutHint: node.ui?.layoutHint,
    preservedTransitions: preserved.length ? preserved : undefined,
  };

  applyNodeLink(meta, node, hasTransitions);

  return {
    uiId: node.id,
    internalId: node.id,
    title: node.ui?.stepTitle?.trim() || humanizeNodeId(node.id),
    message: node.message ?? '',
    responses,
    metadata: meta,
  };
}

/**
 * Convierte el DTO técnico del backend al modelo de la UI de conversación.
 */
export function flowToConversationViewModel(flow: Flow): ConversationViewModel {
  const steps = flow.nodes.map((n, i) => nodeToStep(n, i));
  return {
    flowId: flow.id,
    flowName: flow.name,
    description: flow.description,
    version: flow.version,
    status: flow.status,
    entryStepId: flow.entryNode,
    fallbackStepId: flow.fallbackNode,
    steps,
    /** Reservado para futuras vistas avanzadas; el editor simple no muestra avisos aquí. */
    compatibilityWarnings: [],
  };
}

function sortResponsesForSerialize(responses: ConversationResponse[]): ConversationResponse[] {
  return [...responses].sort((a, b) => {
    const pa = a.enginePriority ?? Number.MAX_SAFE_INTEGER;
    const pb = b.enginePriority ?? Number.MAX_SAFE_INTEGER;
    if (pa !== pb) return pa - pb;
    return a.displayOrder - b.displayOrder;
  });
}

type LinkMode = 'parallel' | 'auto' | 'none';

const NODE_LINK: Record<string, (hasTransitions: boolean) => LinkMode> = {
  redirect: () => 'parallel',
  message: (hasTransitions) => (hasTransitions ? 'parallel' : 'auto'),
};

function applyNodeLink(
  meta: ConversationStep['metadata'],
  node: FlowNode,
  hasTransitions: boolean,
) {
  if (!node.nextNode) return;
  const specific = NODE_LINK[node.type];
  const mode = specific ? specific(hasTransitions) : (hasTransitions ? 'parallel' : 'none');
  if (mode === 'auto') meta.messageAutoAdvanceNextNode = node.nextNode;
  else if (mode === 'parallel') meta.parallelNextNode = node.nextNode;
}

const RESPONSE_TRANSITION: Record<
  ConversationResponse['kind'],
  (r: ConversationResponse, prio: { priority?: number }) => FlowTransition
> = {
  exact: (r, prio) => ({ type: 'match', value: r.values[0] ?? '', nextNode: r.destinationStepId, ...prio }),
  anyOf: (r, prio) => ({
    type: 'matchAny',
    value: r.values.length ? r.values : [],
    nextNode: r.destinationStepId,
    ...prio,
  }),
  fallback: (r, prio) => ({ type: 'default', nextNode: r.destinationStepId, ...prio }),
};

function responseToTransition(r: ConversationResponse): FlowTransition {
  const prio = r.enginePriority !== undefined ? { priority: r.enginePriority } : {};
  const build = RESPONSE_TRANSITION[r.kind] ?? RESPONSE_TRANSITION.fallback;
  return build(r, prio);
}

/**
 * Serializa el modelo de conversación al DTO técnico.
 * `base` permite conservar campos de nivel flow no editados en el VM.
 */
function stepToFlowNode(step: ConversationStep): FlowNode {
  const sorted = sortResponsesForSerialize(step.responses);
  const fromRows: FlowTransition[] = sorted.map(responseToTransition);
  const preserved = step.metadata.preservedTransitions ?? [];
  const transitions = [...fromRows, ...preserved];

  const node: FlowNode = {
    id: step.internalId,
    type: step.metadata.nodeType,
    message: step.message || undefined,
    variableName: step.metadata.variableName,
    ui: {
      position: step.metadata.position,
      collapsed: step.metadata.collapsed,
      layoutHint: step.metadata.layoutHint,
      stepTitle: step.title !== humanizeNodeId(step.internalId) ? step.title : undefined,
    },
  };

  if (transitions.length > 0) {
    node.transitions = transitions;
  }

  const { nodeType, messageAutoAdvanceNextNode, parallelNextNode } = step.metadata;
  const applyNext = NEXT_NODE_BY_TYPE[nodeType];
  if (applyNext) {
    applyNext(node, { sorted, preserved, transitions, messageAutoAdvanceNextNode, parallelNextNode });
    return node;
  }
  if (parallelNextNode) node.nextNode = parallelNextNode;
  return node;
}

type NextNodeContext = {
  sorted: ConversationResponse[];
  preserved: FlowTransition[];
  transitions: FlowTransition[];
  messageAutoAdvanceNextNode?: string;
  parallelNextNode?: string;
};

const NEXT_NODE_BY_TYPE: Record<string, (node: FlowNode, ctx: NextNodeContext) => void> = {
  redirect(node, ctx) {
    const dest =
      ctx.sorted[0]?.destinationStepId ||
      ctx.preserved.find(t => t.nextNode)?.nextNode ||
      ctx.parallelNextNode ||
      ctx.messageAutoAdvanceNextNode;
    if (dest) node.nextNode = dest;
  },
  message(node, ctx) {
    if (ctx.transitions.length === 0 && ctx.messageAutoAdvanceNextNode) {
      node.nextNode = ctx.messageAutoAdvanceNextNode;
    } else if (ctx.parallelNextNode) {
      node.nextNode = ctx.parallelNextNode;
    }
  },
  capture(node, ctx) {
    if (ctx.parallelNextNode) node.nextNode = ctx.parallelNextNode;
  },
};

export function conversationViewModelToFlow(
  vm: ConversationViewModel,
  base?: Flow
): Flow {
  const nodes: FlowNode[] = vm.steps.map(stepToFlowNode);

  return {
    id: vm.flowId,
    name: vm.flowName,
    description: vm.description ?? base?.description,
    version: vm.version,
    status: vm.status,
    entryNode: vm.entryStepId,
    fallbackNode: vm.fallbackStepId,
    nodes,
    updatedAt: base?.updatedAt,
    publishedAt: base?.publishedAt,
  };
}

/**
 * Igualdad aproximada para tests: compara campos relevantes del flujo técnico.
 */
export function flowsEqualForRoundTrip(a: Flow, b: Flow): boolean {
  if (
    a.id !== b.id ||
    a.name !== b.name ||
    a.entryNode !== b.entryNode ||
    a.fallbackNode !== b.fallbackNode ||
    a.nodes.length !== b.nodes.length
  ) {
    return false;
  }
  const byId = new Map(b.nodes.map(n => [n.id, n]));
  for (const na of a.nodes) {
    const nb = byId.get(na.id);
    if (!nb) return false;
    if (na.type !== nb.type) return false;
    if ((na.message ?? '') !== (nb.message ?? '')) return false;
    if ((na.variableName ?? '') !== (nb.variableName ?? '')) return false;
    if ((na.nextNode ?? '') !== (nb.nextNode ?? '')) return false;
    const ta = JSON.stringify(na.transitions ?? []);
    const tb = JSON.stringify(nb.transitions ?? []);
    if (ta !== tb) return false;
    const ua = JSON.stringify({
      p: na.ui?.position,
      c: na.ui?.collapsed,
      l: na.ui?.layoutHint,
      s: na.ui?.stepTitle,
    });
    const ub = JSON.stringify({
      p: nb.ui?.position,
      c: nb.ui?.collapsed,
      l: nb.ui?.layoutHint,
      s: nb.ui?.stepTitle,
    });
    if (ua !== ub) return false;
  }
  return true;
}

