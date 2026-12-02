import type { QueryClient } from '@tanstack/react-query';
import type { ConversationMessage, ConversationMessagesResponse } from '../types/conversation.types';
import type { ConversationLiveEvent } from '../types/conversationLive.types';
import { conversationKeys } from '../hooks/useConversations';
import { isInboundUserMessage } from './conversationMessageDisplay';
import { scheduleConversationSearchInvalidation } from './scheduleConversationSearchInvalidation';
import type { LiveReduceContext } from './conversationLiveReduceContext';

type MessageCacheAction = 'append' | 'merge' | 'invalidate' | 'none';

const MESSAGE_CACHE_ACTION: Record<string, (exists: boolean) => MessageCacheAction> = {
  'conversation.message.created': (exists) => (exists ? 'none' : 'append'),
  'conversation.message.updated': (exists) => (exists ? 'merge' : 'invalidate'),
};

function messageCacheAction(type: string, exists: boolean): MessageCacheAction {
  const resolve = MESSAGE_CACHE_ACTION[type];
  if (!resolve) return 'none';
  return resolve(exists);
}

function mergeLiveMessage(existing: ConversationMessage, message: ConversationMessage): ConversationMessage {
  return {
    ...existing,
    ...message,
    attachments: message.attachments ?? existing.attachments,
    dispatch: Object.prototype.hasOwnProperty.call(message, 'dispatch')
      ? message.dispatch
      : existing.dispatch,
    whatsappDelivery: Object.prototype.hasOwnProperty.call(message, 'whatsappDelivery')
      ? message.whatsappDelivery
      : existing.whatsappDelivery,
  };
}

function patchMessageListCache(
  queryClient: QueryClient,
  cacheKey: readonly unknown[],
  event: ConversationLiveEvent,
  message: ConversationMessage,
) {
  const prev = queryClient.getQueryData<ConversationMessagesResponse>(cacheKey);
  if (!prev) return;
  const exists = prev.items.some((m) => m.id === message.id);
  switch (messageCacheAction(event.type, exists)) {
    case 'append':
      queryClient.setQueryData(cacheKey, {
        ...prev,
        items: [...prev.items, message],
        total: (prev.total ?? prev.items.length) + 1,
      });
      return;
    case 'merge':
      queryClient.setQueryData(cacheKey, {
        ...prev,
        items: prev.items.map((m) => (m.id === message.id ? mergeLiveMessage(m, message) : m)),
      });
      return;
    case 'invalidate':
      void queryClient.invalidateQueries({ queryKey: cacheKey });
      return;
    default:
      return;
  }
}

export function applyLiveMessageEffects(ctx: LiveReduceContext) {
  const message = ctx.event.data?.message;
  const conv = ctx.event.data?.conversation;
  if (message && ctx.event.conversationId && !conv) {
    ctx.queryClient.invalidateQueries({ queryKey: conversationKeys.all });
  }
  if (!message || !ctx.event.conversationId) return;

  scheduleConversationSearchInvalidation(ctx.queryClient);
  const userInbound = isInboundUserMessage(message);
  if (ctx.selectedId !== ctx.event.conversationId && userInbound) {
    ctx.result.unreadConversationId = ctx.event.conversationId;
  }

  if (ctx.selectedId === ctx.event.conversationId) {
    const msgKey = conversationKeys.messages(ctx.event.conversationId);
    const tailKey = [...msgKey, 'tail'] as const;
    patchMessageListCache(ctx.queryClient, tailKey, ctx.event, message);
    patchMessageListCache(ctx.queryClient, msgKey, ctx.event, message);
  }
}
