import { describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { conversationKeys } from '../hooks/useConversations';
import type { ConversationListResponse, InboxConversationItem } from '../types/conversation.types';
import { applyConversationSnapshot } from './conversationLiveListReducer';

const conv = {
  id: 'c1',
  channel: 'simulator',
  provider: 'internal',
  phoneNumber: null,
  displayName: 'Test',
  status: 'waiting_human',
  assignedAgentId: null,
  currentFlowId: null,
  currentFlowVersion: null,
  currentNodeKey: null,
  lastMessageAt: '2026-05-22T10:00:00.000Z',
  startedAt: '2026-05-22T09:00:00.000Z',
  closedAt: null,
  lastMessage: null,
  humanHandoff: null,
} satisfies InboxConversationItem;

describe('applyConversationSnapshot', () => {
  it('inserta la conversación en la lista y marca el handoff si no está abierta', () => {
    const queryClient = new QueryClient();
    const listKey = [...conversationKeys.all, 'list', {}] as const;
    queryClient.setQueryData<ConversationListResponse>(listKey, {
      items: [],
      total: 0,
      limit: 20,
      offset: 0,
    });
    const result: { handoffConversationId?: string; unreadConversationId?: string } = {};
    applyConversationSnapshot({
      queryClient,
      selectedId: null,
      viewerAgentId: null,
      result,
      event: {
        type: 'conversation.updated',
        conversationId: 'c1',
        occurredAt: '2026-05-22T10:00:00.000Z',
        data: { conversation: conv },
      },
    });
    const list = queryClient.getQueryData<ConversationListResponse>(listKey);
    expect(list?.items.map((item) => item.id)).toEqual(['c1']);
    expect(result.handoffConversationId).toBe('c1');
    expect(result.unreadConversationId).toBe('c1');
  });
});
