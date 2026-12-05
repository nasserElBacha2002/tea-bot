import {
  handleInbound,
  persistInboundWithMedia,
  handleRuntimeSessionReset,
} from './inbound-message-persistence.service.js';
import {
  replayCommittedTurn,
  finishReentry,
  handleOutbound,
} from './automatic-reply-persistence.service.js';
import { handleHumanHandoff } from './handoff-reply-persistence.service.js';
import conversationService from './conversation.service.js';
import { isConversationDbEnabled } from '../db/index.js';

/**
 * Envuelve operaciones DB: loguea y no relanza (webhook sigue).
 * required no traga el error cuando la base está habilitada.
 * Si la base está apagada, sigue devolviendo null para que el motor responda sin persistencia.
 * @param {string} label
 * @param {() => Promise<any>} fn
 * @param {{ required?: boolean }} [options]
 */
async function safeRun(label, fn, { required = false } = {}) {
  if (!isConversationDbEnabled()) return null;
  try {
    return await fn();
  } catch (error) {
    // Only optional persistence in non-strict mode can fall back to null.
    console.error(`[ConversationDB] ${label} failed:`, error instanceof Error ? error.message : String(error));
    if (required || process.env.CONVERSATION_DB_STRICT === '1') {
      throw error;
    }
    return null;
  }
}

export default {
  isEnabled: () => conversationService.isEnabled(),
  safeRun,
  handleInbound(event) {
    return handleInbound(event, this.finishReentry);
  },
  persistInboundWithMedia,
  handleRuntimeSessionReset,
  replayCommittedTurn,
  finishReentry,
  handleOutbound,
  handleHumanHandoff,
};
