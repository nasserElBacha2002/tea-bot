import { HUMAN_NODE_IDS } from './handoff-detection.js';
import { normalizeGlobalCommandInput, detectGlobalCommand } from './global-commands.js';

const UNSAFE_RESUME_NODES = new Set([...HUMAN_NODE_IDS, 'fallback_global', 'fallback']);

export const RETURN_TO_BOT_EVENT = 'conversation_returned_to_bot';

export const RETURN_TO_BOT_BODY =
  'Conversación cerrada por el equipo. El bot retomará la atención.';

/** El fallback del cursor viejo no es un paso del flujo. */
const LEGACY_PARKED_NODE_KEYS = new Set(['fallback_global', 'fallback']);

/**
 * Outbound posteriores al cierre humano. Un nodo real, o un mensaje de agente,
 * significa que el hilo ya siguió. Esos casos no se rearman.
 * @param {object[] | null | undefined} outboundMessages
 */
export function hasFlowProgressAfterReturn(outboundMessages) {
  if (!Array.isArray(outboundMessages)) return false;
  for (const message of outboundMessages) {
    if (!message || message.direction === 'inbound') continue;
    if (message.senderType === 'agent') return true;
    if (message.senderType !== 'bot') continue;
    const nodeKey = String(message.metadataJson?.nodeKey || '').trim();
    if (!nodeKey || LEGACY_PARKED_NODE_KEYS.has(nodeKey)) continue;
    return true;
  }
  return false;
}

/** Respuestas inválidas persistidas antes de salir de awaiting_choice. */
export const MAX_INVALID_REENTRY_ATTEMPTS = 3;

/** unknown: tests y proceso aún no probeado. missing: código nuevo sin la columna. */
let reentryColumnState = 'unknown';

export function noteReentryColumn(present) {
  if (present == null) reentryColumnState = 'unknown';
  else reentryColumnState = present ? 'ready' : 'missing';
}

export function getReentryColumnState() {
  return reentryColumnState;
}

const CONTINUE_INPUTS = new Set([
  '1',
  'si',
  'continuar',
  'seguir',
  'anterior',
  'retomar',
]);

const FRESH_INPUTS = new Set([
  '2',
  'no',
  'nueva',
  'nuevo',
  'empezar',
  'comenzar',
  'reiniciar',
  'nueva consulta',
  'consulta nueva',
]);

export const REENTRY_PROMPT = [
  '¿Seguimos con tu consulta anterior o preferís empezar una nueva?',
  '',
  '1. Continuar',
  '2. Nueva consulta',
  '',
  'También podés escribir *menú* o pedir hablar con una persona.',
].join('\n');

/**
 * `legacy` restaura el cursor de cierre anterior.
 * `degraded` solo cuando falta la columna: el cierre deja el nodo en null y no escribe reentry_json.
 * Cualquier otro valor, incluido el default, usa el prompt de reentrada.
 */
export function resolveReentryPolicy() {
  const raw = String(process.env.REENTRY_POLICY ?? 'prompt').trim().toLowerCase();
  if (raw === 'legacy') return 'legacy';
  if (reentryColumnState === 'missing') return 'degraded';
  return 'prompt';
}

/**
 * Horas sin actividad antes de ofrecer reentrada en conversaciones solo-bot.
 * 0 o negativo desactiva. Default 12.
 */
export function resolveReentryInactivityHours() {
  const raw = process.env.REENTRY_INACTIVITY_HOURS;
  if (raw === undefined || String(raw).trim() === '') return 12;
  const hours = Number(raw);
  if (!Number.isFinite(hours) || hours <= 0) return 0;
  return hours;
}

/**
 * @param {Date | string | null | undefined} referenceAt último mensaje antes del inbound actual
 * @param {Date} [now]
 */
export function isPastReentryInactivityThreshold(referenceAt, now = new Date()) {
  const hours = resolveReentryInactivityHours();
  if (hours <= 0) return false;
  const ref = referenceAt instanceof Date ? referenceAt : new Date(referenceAt);
  if (!Number.isFinite(ref.getTime())) return false;
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  return nowMs - ref.getTime() >= hours * 60 * 60 * 1000;
}

export function normalizeFlowVersion(value) {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw) return '';
  return raw.startsWith('v') ? raw.slice(1) : raw;
}

function transitionContract(transition) {
  if (!transition || typeof transition !== 'object') return null;
  return {
    type: transition.type || null,
    value: transition.value === undefined ? null : transition.value,
    next: transition.nextNode || transition.nextNodeKey || transition.to || null,
  };
}

/** Contrato del nodo que el motor va a ejecutar. No incluye la versión. */
export function nodeResumeContract(node) {
  if (!node || typeof node !== 'object') return null;
  const message = typeof node.message === 'string' ? node.message.trim() : '';
  if (!message) return null;
  const transitions = Array.isArray(node.transitions)
    ? node.transitions.map(transitionContract).filter(Boolean)
    : [];
  return JSON.stringify({ id: String(node.id || ''), message, transitions });
}

/**
 * No reanuda una versión histórica dentro del motor publicado.
 * Misma versión: restaurar el nodo publicado.
 * Otra versión con el mismo contrato: migrar explícitamente al publicado.
 * Nodo ausente, modificado o versión no verificable: reinicio seguro.
 */
export function decideResumeCompatibility({
  snapshotVersion,
  publishedVersion,
  publishedNode,
  historicalNode = null,
  historicalLoaded = false,
}) {
  if (!nodeResumeContract(publishedNode)) {
    return { decision: 'restart', reason: 'node_removed' };
  }
  const snapshot = normalizeFlowVersion(snapshotVersion);
  const published = normalizeFlowVersion(publishedVersion);
  if (!snapshot) {
    return { decision: 'restart', reason: 'version_unknown' };
  }
  if (snapshot === published) {
    return { decision: 'restore', reason: 'same_version' };
  }
  if (!historicalLoaded) {
    return { decision: 'restart', reason: 'historical_unavailable' };
  }
  if (!nodeResumeContract(historicalNode)) {
    return { decision: 'restart', reason: 'historical_node_missing' };
  }
  if (nodeResumeContract(historicalNode) !== nodeResumeContract(publishedNode)) {
    return { decision: 'restart', reason: 'node_modified' };
  }
  return { decision: 'migrate', reason: 'migrated_published' };
}

export function isSafeResumeNode(nodeKey) {
  const key = String(nodeKey || '').trim();
  return key.length > 0 && !UNSAFE_RESUME_NODES.has(key);
}

function lastSafeNode(list) {
  if (!Array.isArray(list)) return null;
  for (let index = list.length - 1; index >= 0; index -= 1) {
    const item = list[index];
    const key = typeof item === 'string' ? item : '';
    if (isSafeResumeNode(key)) return key.trim();
  }
  return null;
}

function resumeNodeFromTrail(trail) {
  if (!Array.isArray(trail)) return null;
  for (let index = trail.length - 1; index >= 0; index -= 1) {
    const step = trail[index];
    if (!step || typeof step !== 'object') continue;
    if (isSafeResumeNode(step.to)) return String(step.to).trim();
    if (isSafeResumeNode(step.from)) return String(step.from).trim();
  }
  return null;
}

function capList(value, max = 100) {
  if (!Array.isArray(value)) return [];
  return value.slice(-max);
}

function copyObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return { ...value };
}

/**
 * Nodo de flujo al que se puede volver. Ignora handoff y fallback.
 * @param {object | null | undefined} memorySession
 * @param {object | null | undefined} openSession
 */
export function pickResumeNode(memorySession, openSession) {
  const memoryNode = isSafeResumeNode(memorySession?.currentNode)
    ? String(memorySession.currentNode).trim()
    : null;
  const sessionNode = isSafeResumeNode(openSession?.currentNodeKey)
    ? String(openSession.currentNodeKey).trim()
    : null;

  return (
    resumeNodeFromTrail(memorySession?.transitionTrail)
    || lastSafeNode(memorySession?.history)
    || lastSafeNode(memorySession?.visitedNodes)
    || memoryNode
    || resumeNodeFromTrail(openSession?.trackingJson?.transitionTrail)
    || lastSafeNode(openSession?.historyJson)
    || lastSafeNode(openSession?.trackingJson?.visitedNodes)
    || sessionNode
    || null
  );
}

function snapshotFlowIdentity(conversation, openSession, memorySession) {
  return {
    flowId: memorySession?.flowId || openSession?.flowId || conversation?.currentFlowId || null,
    flowVersion:
      memorySession?.flowVersion
      || openSession?.flowVersion
      || conversation?.currentFlowVersion
      || null,
  };
}

function snapshotSessionPayload(memorySession, openSession) {
  const openTracking = openSession?.trackingJson && typeof openSession.trackingJson === 'object'
    ? openSession.trackingJson
    : {};
  return {
    variables: copyObject(memorySession?.variables || openSession?.variablesJson),
    history: capList(memorySession?.history || openSession?.historyJson),
    tracking: {
      answers: copyObject(memorySession?.answers || openTracking.answers),
      visitedNodes: capList(memorySession?.visitedNodes || openTracking.visitedNodes),
      transitionTrail: capList(memorySession?.transitionTrail || openTracking.transitionTrail),
    },
    sourceSessionId: openSession?.id || null,
  };
}

/**
 * Snapshot persistido en conversations.reentry_json al cerrar una atención humana.
 * @param {{
 *   conversation?: { currentFlowId?: string | null, currentFlowVersion?: string | null } | null,
 *   openSession?: object | null,
 *   memorySession?: object | null,
 *   capturedAt?: string,
 * }} [params]
 */
export function buildReentrySnapshot({
  conversation,
  openSession = null,
  memorySession = null,
  capturedAt = new Date().toISOString(),
} = {}) {
  const flow = snapshotFlowIdentity(conversation, openSession, memorySession);
  const sessionPayload = snapshotSessionPayload(memorySession, openSession);
  return {
    v: 1,
    status: 'pending',
    flowId: flow.flowId,
    flowVersion: flow.flowVersion,
    resumeNodeKey: pickResumeNode(memorySession, openSession),
    variables: sessionPayload.variables,
    history: sessionPayload.history,
    tracking: sessionPayload.tracking,
    sourceSessionId: sessionPayload.sourceSessionId,
    capturedAt,
  };
}

function stripKeycapDigits(text) {
  return String(text || '').replace(/([0-9])\uFE0F?\u20E3/g, '$1');
}

/**
 * El primer texto (status pending) no se interpreta como elección,
 * salvo un comando global de menú o de persona.
 *
 * @param {string} text
 * @param {'pending' | 'awaiting_choice'} phase
 * @returns {'present' | 'continue' | 'fresh' | 'human' | 'reprompt'}
 */
const REENTRY_INPUT_CLASSIFIERS = [
  (ctx) => (ctx.globalCommand.type === 'human' ? 'human' : null),
  (ctx) => (ctx.globalCommand.type === 'menu' ? 'fresh' : null),
  (ctx) => (ctx.phase !== 'awaiting_choice' ? 'present' : null),
  (ctx) => (ctx.globalCommand.type === 'back' ? 'continue' : null),
  (ctx) => (CONTINUE_INPUTS.has(ctx.key) ? 'continue' : null),
  (ctx) => (FRESH_INPUTS.has(ctx.key) ? 'fresh' : null),
];

export function classifyReentryInput(text, phase) {
  const normalizedText = stripKeycapDigits(text);
  const globalCommand = detectGlobalCommand(normalizedText);
  const key = normalizeGlobalCommandInput(normalizedText);
  const ctx = { phase, globalCommand, key };
  for (const classify of REENTRY_INPUT_CLASSIFIERS) {
    const outcome = classify(ctx);
    if (outcome) return outcome;
  }
  return 'reprompt';
}
