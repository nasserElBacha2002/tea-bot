import { describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { conversationKeys } from '../hooks/useConversations';
import { applyLiveMessageEffects } from './conversationLiveMessageReducer';

describe('applyLiveMessageEffects', () => {
  it('agrega un mensaje creado al cache de la conversación abierta', () => {
    const queryClient = new QueryClient();
    const message = {
      id: 'm2',
      conversationId: 'c1',
      direction: 'inbound' as const,
      senderType: 'user' as const,
      body: 'nuevo',
      provider: 'internal',
      providerMessageId: null,
      metadata: null,
      createdAt: '2026-05-22T10:01:00.000Z',
    };
    const msgKey = conversationKeys.messages('c1');
    queryClient.setQueryData(msgKey, { items: [], total: 0, limit: 50 });
    applyLiveMessageEffects({
      queryClient,
      selectedId: 'c1',
      viewerAgentId: null,
      result: {},
      event: {
        type: 'conversation.message.created',
        conversationId: 'c1',
        occurredAt: message.createdAt,
        data: { message },
      },
    });
    const cached = queryClient.getQueryData<{ items: { id: string }[]; total: number }>(msgKey);
    expect(cached?.items.map((item) => item.id)).toEqual(['m2']);
    expect(cached?.total).toBe(1);
  });
});
