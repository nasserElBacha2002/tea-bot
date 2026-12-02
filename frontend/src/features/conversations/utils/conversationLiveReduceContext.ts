import type { QueryClient } from '@tanstack/react-query';
import type { ConversationLiveEvent } from '../types/conversationLive.types';

export interface LiveEventApplyResult {
  unreadConversationId?: string;
  newConversationId?: string;
  handoffConversationId?: string;
}

export interface LiveReduceContext {
  queryClient: QueryClient;
  event: ConversationLiveEvent;
  selectedId: string | null;
  viewerAgentId: string | null;
  result: LiveEventApplyResult;
}

export function readLiveEventPayload(event: ConversationLiveEvent) {
  const conv = event.data?.conversation;
  const message = event.data?.message;
  const lastMessage = event.data?.lastMessage ?? (message
    ? {
        body: message.body,
        direction: message.direction,
        senderType: message.senderType,
        createdAt: message.createdAt,
      }
    : undefined);
  const humanHandoff = event.data?.humanHandoff ?? conv?.humanHandoff ?? undefined;
  return { conv, message, lastMessage, humanHandoff };
}
