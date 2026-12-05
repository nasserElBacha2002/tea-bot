import conversationRepository from '../repositories/conversation.repository.js';
import flowLoader from '../utils/flow-loader.js';
import { runExportFinalizedConversation } from './conversation-export/finalize.js';

class ConversationExportService {
  async _resolveConversationForSession(userId, session, context = {}) {
    if (!conversationRepository.isEnabled()) return null;
    try {
      if (context.conversationId) {
        const explicit = await conversationRepository.findById(context.conversationId);
        if (!explicit) {
          return null;
        }
        if (session?.phone && explicit.phoneNumber) {
          const rawPhone = String(session.phone)
            .replace(/^twilio:/i, '')
            .replace(/^meta:/i, '')
            .replace(/^whatsapp:/i, '')
            .trim();
          if (rawPhone && explicit.phoneNumber !== rawPhone) {
            console.warn(
              `[ConversationExport] identity_mismatch conversationId=${explicit.id}`,
            );
            return null;
          }
        }
        if (context.flowId && explicit.currentFlowId && String(context.flowId) !== String(explicit.currentFlowId)) {
          return null;
        }
        if (context.flowVersion && explicit.currentFlowVersion
          && String(context.flowVersion) !== String(explicit.currentFlowVersion)) {
          return null;
        }
        if (context.channel && explicit.channel && context.channel !== explicit.channel) {
          return null;
        }
        return explicit;
      }
      const channel = context.channel || 'whatsapp';
      return await conversationRepository.findByChannelAndExternalUserId(channel, userId);
    } catch (error) {
      // Export can still use runtime context when the optional conversation lookup fails.
      console.warn(`[ConversationExport] conversation_lookup_failed reason=${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }

  async _resolveFlowForLabels(session, context = {}) {
    const flowId = session?.flowId || context.flowId;
    if (!flowId) return null;
    try {
      return await flowLoader.getFlow(flowId);
    } catch {
      // Fallback classification can run without flow metadata when the loader is unavailable.
      return null;
    }
  }

  async exportFinalizedConversation(userId, finalStatus, context = {}, perfContext = null) {
    return runExportFinalizedConversation(this, userId, finalStatus, context, perfContext);
  }
}

const conversationExportService = new ConversationExportService();
export default conversationExportService;