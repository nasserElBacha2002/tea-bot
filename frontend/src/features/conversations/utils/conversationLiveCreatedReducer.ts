import { conversationKeys } from '../hooks/useConversations';
import { isInboundUserMessage } from './conversationMessageDisplay';
import { readLiveEventPayload, type LiveReduceContext } from './conversationLiveReduceContext';

const ASSIGNMENT_WITHOUT_SNAPSHOT = new Set(['conversation.updated', 'conversation.assigned']);
const CREATED_EVENT = 'conversation.created';

export function invalidateAssignmentWithoutSnapshot(ctx: LiveReduceContext) {
  const { conv } = readLiveEventPayload(ctx.event);
  if (
    ASSIGNMENT_WITHOUT_SNAPSHOT.has(ctx.event.type)
    && ctx.event.conversationId
    && !conv
  ) {
    ctx.queryClient.invalidateQueries({ queryKey: conversationKeys.all });
  }
}

export function applyCreatedConversation(ctx: LiveReduceContext) {
  const { conv, message } = readLiveEventPayload(ctx.event);
  if (ctx.event.type !== CREATED_EVENT || !ctx.event.conversationId) return;
  if (!conv) {
    ctx.queryClient.invalidateQueries({ queryKey: conversationKeys.all });
  }
  if (ctx.selectedId !== ctx.event.conversationId) {
    ctx.result.newConversationId = ctx.event.conversationId;
    if (message && isInboundUserMessage(message)) {
      ctx.result.unreadConversationId = ctx.event.conversationId;
    }
  }
}
