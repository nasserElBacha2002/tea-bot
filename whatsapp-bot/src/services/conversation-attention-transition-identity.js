import { HUMAN_NODE_IDS } from '../utils/handoff-detection.js';
import {
  CONVERSATION_STATUSES,
  UUID_REGEX,
} from './conversation-attention-transition-codes.js';

const KNOWN_LOG_NODE_KEYS = new Set([...HUMAN_NODE_IDS, 'welcome']);

export function sanitizeUuid(value) {
  const text = value == null ? null : String(value).trim();
  if (!text || !UUID_REGEX.test(text)) return null;
  return text.toLowerCase();
}

function sanitizeKnownNodeKey(value) {
  const text = value == null ? null : String(value).trim();
  if (!text || !KNOWN_LOG_NODE_KEYS.has(text)) return null;
  return text;
}

function sanitizeConversationStatus(value) {
  const text = value == null ? null : String(value).trim();
  if (!text || !CONVERSATION_STATUSES.has(text)) return null;
  return text;
}

function sanitizeResolvedHandoffIds(value) {
  if (!Array.isArray(value)) return null;
  const ids = [];
  for (const item of value) {
    const id = sanitizeUuid(item);
    if (id) ids.push(id);
    if (ids.length >= 32) break;
  }
  return ids.length > 0 ? ids : null;
}

/**
 * @returns {boolean} true si la clave pertenece a este grupo
 */
export function applyIdentityField(event, key, value) {
  if (key === 'conversationId' || key === 'handoffId' || key === 'actorAgentId') {
    const id = sanitizeUuid(value);
    if (id) event[key] = id;
    return true;
  }
  if (key === 'resolvedHandoffIds') {
    const ids = sanitizeResolvedHandoffIds(value);
    if (ids) event.resolvedHandoffIds = ids;
    return true;
  }
  if (key === 'previousStatus' || key === 'newStatus') {
    const status = sanitizeConversationStatus(value);
    if (status) event[key] = status;
    return true;
  }
  if (key === 'nodeKey' || key === 'resumeNodeKey' || key === 'previousNodeKey') {
    const nodeKey = sanitizeKnownNodeKey(value);
    if (nodeKey) event[key] = nodeKey;
    return true;
  }
  return false;
}
