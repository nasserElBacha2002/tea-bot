import {
  isEnabled,
  findOrCreateTwilioConversation,
  updateStatus,
  markWaitingHuman,
  markAssigned,
  markBotActive,
  closeConversation,
  returnConversationToBot,
  reloadConversation,
  reopenClosedConversationIfNeeded,
} from './conversation-lifecycle.service.js';
import {
  getOrCreateActiveSession,
  syncSessionFromFlowEngine,
  endActiveSessionsForConversation,
} from './conversation-session-sync.service.js';
import {
  persistOutboundBotMessage,
  publishPersistedOutbound,
  persistInboundMessage,
} from './conversation-message-write.service.js';
import { hydrateRuntimeSessionIfNeeded } from './conversation-session-hydration.service.js';

export { buildTwilioConversationFields } from './conversation-lifecycle.service.js';
export { buildSessionSyncPatch } from './conversation-session-sync.service.js';

export default {
  isEnabled,
  findOrCreateTwilioConversation,
  updateStatus,
  markWaitingHuman,
  markAssigned,
  markBotActive,
  closeConversation,
  returnConversationToBot,
  reloadConversation,
  reopenClosedConversationIfNeeded,
  getOrCreateActiveSession,
  hydrateRuntimeSessionIfNeeded,
  syncSessionFromFlowEngine,
  endActiveSessionsForConversation,
  persistOutboundBotMessage,
  publishPersistedOutbound,
  persistInboundMessage,
};
