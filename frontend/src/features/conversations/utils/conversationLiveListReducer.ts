import type { QueryClient } from '@tanstack/react-query';
import type {
  ConversationDetailResponse,
  ConversationListResponse,
  InboxConversationItem,
} from '../types/conversation.types';
import { conversationKeys } from '../hooks/useConversations';
import { liveEventNeedsDetailRefresh } from './conversationLiveDetailRefresh';
import { readLiveEventPayload, type LiveReduceContext } from './conversationLiveReduceContext';
import { liveAttentionPatch } from './liveAttentionPatch';

export type { LiveEventApplyResult, LiveReduceContext } from './conversationLiveReduceContext';

function upsertListItem(
  items: InboxConversationItem[],
  item: InboxConversationItem,
): InboxConversationItem[] {
  const idx = items.findIndex((c) => c.id === item.id);
  const next = [...items];
  if (idx >= 0) next[idx] = item;
  else next.unshift(item);
  next.sort((a, b) => {
    const ta = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
    const tb = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
    return tb - ta;
  });
  return next;
}

function mergeInboxListItem(
  existing: InboxConversationItem | undefined,
  conv: InboxConversationItem,
  lastMessage: InboxConversationItem['lastMessage'] | undefined,
  humanHandoff: InboxConversationItem['humanHandoff'] | undefined,
  viewerAgentId?: string | null,
): InboxConversationItem {
  return {
    ...(existing ?? {}),
    ...conv,
    id: conv.id,
    displayName: conv.displayName ?? existing?.displayName ?? null,
    contactEmail: conv.contactEmail ?? existing?.contactEmail ?? null,
    lastMessage: lastMessage ?? conv.lastMessage ?? existing?.lastMessage ?? null,
    humanHandoff: humanHandoff ?? conv.humanHandoff ?? existing?.humanHandoff ?? null,
    ...liveAttentionPatch(existing, conv, viewerAgentId),
  };
}

function patchListQueries(
  queryClient: QueryClient,
  updater: (data: ConversationListResponse) => ConversationListResponse,
) {
  const entries = queryClient.getQueriesData<ConversationListResponse>({
    queryKey: conversationKeys.all,
  });
  for (const [key, data] of entries) {
    if (!data || !Array.isArray(key) || key[1] !== 'list') continue;
    queryClient.setQueryData(key, updater(data));
  }
}

function isWaitingHumanHandoff(conv: InboxConversationItem | undefined): boolean {
  return conv?.status === 'waiting_human';
}

export function applyConversationSnapshot(ctx: LiveReduceContext) {
  const { conv, lastMessage, humanHandoff } = readLiveEventPayload(ctx.event);
  if (!conv || !ctx.event.conversationId) return;
  const conversationId = ctx.event.conversationId;
  patchListQueries(ctx.queryClient, (data) => {
    const existing = data.items.find((i) => i.id === conv.id);
    const listItem = mergeInboxListItem(existing, conv, lastMessage, humanHandoff, ctx.viewerAgentId);
    return {
      ...data,
      items: upsertListItem(data.items, listItem),
      total: Math.max(
        data.total,
        data.items.some((i) => i.id === listItem.id) ? data.total : data.total + 1,
      ),
    };
  });

  const detailKey = conversationKeys.detail(conversationId);
  const prevDetail = ctx.queryClient.getQueryData<ConversationDetailResponse>(detailKey);
  if (prevDetail) {
    ctx.queryClient.setQueryData(detailKey, {
      ...prevDetail,
      conversation: {
        ...prevDetail.conversation,
        ...conv,
        displayName: conv.displayName ?? prevDetail.conversation.displayName,
        assignedAgentId:
          conv.assignedAgentId !== undefined
            ? conv.assignedAgentId
            : prevDetail.conversation.assignedAgentId,
        ...liveAttentionPatch(prevDetail.conversation, conv, ctx.viewerAgentId),
      },
      humanHandoff: humanHandoff ?? prevDetail.humanHandoff,
    });
  } else if (ctx.selectedId === conversationId && isWaitingHumanHandoff(conv)) {
    void ctx.queryClient.invalidateQueries({ queryKey: detailKey });
  }

  if (liveEventNeedsDetailRefresh(conv)) {
    void ctx.queryClient.invalidateQueries({ queryKey: detailKey });
  }

  if (isWaitingHumanHandoff(conv) && ctx.selectedId !== conversationId) {
    ctx.result.handoffConversationId = conversationId;
    ctx.result.unreadConversationId = conversationId;
  }
}
