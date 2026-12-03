import { twilioTurnOutboundId } from '../monitoring/webhook-events.service.js';
import conversationService from './conversation.service.js';
import humanHandoffService from './human-handoff.service.js';
import sessionService from './session.service.js';
import { resolveHandoffConfirmationMessage } from '../utils/handoff-detection.js';

/**
 * Tras detectar handoff en el motor: cola humana, pausa sesión, confirma una vez.
 * @returns {Promise<{ reply: string, shouldSendTwiml: boolean, aborted?: boolean, handoff?: object } | null>}
 */
export async function handleHumanHandoff(conversationContext, engineResult, event) {
  if (!conversationService.isEnabled() || !conversationContext?.conversation) return null;

  const memorySession = sessionService.getSession(event.userId);
  const confirmation = resolveHandoffConfirmationMessage(
    engineResult?.currentNodeId || conversationContext.conversation.currentNodeKey,
    engineResult?.reply,
  );
  let persistedMessage = null;
  const handoffResult = await humanHandoffService.processEngineHandoff(
    conversationContext,
    engineResult,
    event,
    {
      memorySession,
      persistInside: async (transaction, conversation) => {
        persistedMessage = await conversationService.persistOutboundBotMessage(
          conversation,
          confirmation,
          {
            flowId: engineResult?.flowId || conversation.currentFlowId,
            flowVersion: memorySession?.flowVersion || conversation.currentFlowVersion,
            nodeKey: engineResult?.currentNodeId || conversation.currentNodeKey,
            event: 'human_handoff_requested',
            providerMessageId: twilioTurnOutboundId(event?.messageId),
          },
          { transaction, deferNotify: true },
        );
      },
    },
  );

  if (handoffResult.aborted || handoffResult.shouldSendConfirmation === false) {
    return {
      reply: null,
      shouldSendTwiml: false,
      aborted: true,
      handoff: handoffResult.handoff,
    };
  }

  if (persistedMessage) {
    await conversationService.publishPersistedOutbound(
      handoffResult.conversation,
      persistedMessage,
      { handoff: handoffResult.handoff },
    );
  }

  return {
    reply: handoffResult.confirmationMessage || confirmation,
    shouldSendTwiml: true,
    handoff: handoffResult.handoff,
  };
}
