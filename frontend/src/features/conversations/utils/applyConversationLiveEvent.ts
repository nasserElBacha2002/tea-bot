import type { QueryClient } from '@tanstack/react-query';
import type { ConversationMessage } from '../types/conversation.types';
import type { ConversationLiveEvent } from '../types/conversationLive.types';
import {
  applyCreatedConversation,
  invalidateAssignmentWithoutSnapshot,
} from './conversationLiveCreatedReducer';
import { applyConversationSnapshot } from './conversationLiveListReducer';
import type { LiveEventApplyResult } from './conversationLiveReduceContext';
import { applyLiveMessageEffects } from './conversationLiveMessageReducer';

export { liveEventNeedsDetailRefresh } from './conversationLiveDetailRefresh';

export function applyConversationLiveEvent(
  queryClient: QueryClient,
  event: ConversationLiveEvent,
  selectedId: string | null,
  viewerAgentId: string | null = null,
): LiveEventApplyResult {
  const result: LiveEventApplyResult = {};
  const ctx = { queryClient, event, selectedId, viewerAgentId, result };
  invalidateAssignmentWithoutSnapshot(ctx);
  applyCreatedConversation(ctx);
  applyConversationSnapshot(ctx);
  applyLiveMessageEffects(ctx);
  return result;
}

export function appendMessageIfNew(
  items: ConversationMessage[],
  message: ConversationMessage,
): ConversationMessage[] {
  if (items.some((m) => m.id === message.id)) return items;
  return [...items, message];
}
