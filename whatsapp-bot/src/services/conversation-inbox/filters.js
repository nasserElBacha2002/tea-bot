import { CONVERSATION_CHANNELS } from '../../constants/conversation-channels.js';
import { mapConversationPublic } from '../../utils/conversation-inbox.mapper.js';
import { labelForAssignedAgent } from '../../utils/agent-identity.js';
import { canTakeoverConversation } from '../../auth/roles.js';
import { describeTakeoverAccess } from '../conversation-takeover.service.js';

const ALLOWED_STATUS = new Set(['bot', 'waiting_human', 'assigned', 'closed', 'paused']);
/** @type {Set<string>} */
const ALLOWED_CHANNEL = new Set(CONVERSATION_CHANNELS);
const ALLOWED_PROVIDER = new Set(['twilio', 'internal']);
const ALLOWED_SORT = new Set([
  'last_message_at_desc',
  'last_message_at_asc',
  'started_at_desc',
]);

export const HUMAN_REPLY_STATUSES = new Set(['waiting_human', 'assigned', 'paused']);

/**
 * @param {Record<string, any>} [query]
 */
export function parseListFilters(query = {}) {
  const filters = {
    limit: query.limit,
    offset: query.offset,
    sort: ALLOWED_SORT.has(query.sort) ? query.sort : 'last_message_at_desc',
  };

  if (query.status && ALLOWED_STATUS.has(String(query.status))) {
    filters.status = query.status;
  }
  if (query.channel && ALLOWED_CHANNEL.has(String(query.channel))) {
    filters.channel = query.channel;
  }
  if (query.provider && ALLOWED_PROVIDER.has(String(query.provider))) {
    filters.provider = query.provider;
  }
  if (query.search && String(query.search).trim()) {
    filters.search = String(query.search).trim();
  }
  const reentryFlag = String(query.reentryPending ?? '').toLowerCase();
  if (reentryFlag === '1' || reentryFlag === 'true' || reentryFlag === 'yes') {
    filters.reentryPending = true;
  }

  return filters;
}

export function humanAttentionReplyAllowed(locked, viewer) {
  if (!viewer?.agentId || !canTakeoverConversation(viewer.role)) return false;
  return locked?.status === 'assigned' || locked?.status === 'paused';
}

/** @param {object} row @param {object | null} actor */
export function withAttention(row, actor) {
  const access = describeTakeoverAccess(row, actor);
  return {
    ...mapConversationPublic(row),
    ...access,
    assignedAgentLabel: labelForAssignedAgent(row?.assignedAgentId),
  };
}