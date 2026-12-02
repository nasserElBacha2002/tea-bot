import { describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { conversationKeys } from '../hooks/useConversations';
import { applyLiveMessageEffects } from './conversationLiveMessageReducer';

const createdAt = '2026-05-22T10:01:00.000Z';

function message(id: string) {
  return {
    id,
    conversationId: 'c1',
    direction: 'inbound' as const,
    senderType: 'user' as const,
    body: id,
    provider: 'internal',
    providerMessageId: null,
    metadata: null,
    createdAt,
  };
}

function tailKey() {
  return [...conversationKeys.messages('c1'), 'tail'] as const;
}

describe('applyLiveMessageEffects', () => {
  it('agrega un mensaje creado al cache tail que lee la conversación abierta', () => {
    const queryClient = new QueryClient();
    const key = tailKey();
    queryClient.setQueryData(key, { items: [], total: 0, limit: 50 });
    applyLiveMessageEffects({
      queryClient,
      selectedId: 'c1',
      viewerAgentId: null,
      result: {},
      event: {
        type: 'conversation.message.created',
        conversationId: 'c1',
        occurredAt: createdAt,
        data: { message: message('m2') },
      },
    });
    const cached = queryClient.getQueryData<{ items: { id: string }[]; total: number }>(key);
    expect(cached?.items.map((item) => item.id)).toEqual(['m2']);
    expect(cached?.total).toBe(1);
  });

  it('no duplica un mensaje creado que ya está en el cache tail', () => {
    const queryClient = new QueryClient();
    const key = tailKey();
    queryClient.setQueryData(key, { items: [message('m2')], total: 1, limit: 50 });
    applyLiveMessageEffects({
      queryClient,
      selectedId: 'c1',
      viewerAgentId: null,
      result: {},
      event: {
        type: 'conversation.message.created',
        conversationId: 'c1',
        occurredAt: createdAt,
        data: { message: message('m2') },
      },
    });
    const cached = queryClient.getQueryData<{ items: { id: string }[]; total: number }>(key);
    expect(cached?.items.map((item) => item.id)).toEqual(['m2']);
    expect(cached?.total).toBe(1);
  });

  it('invalida el cache tail si llega una actualización de un mensaje que no está', () => {
    const queryClient = new QueryClient();
    const key = tailKey();
    const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries');
    queryClient.setQueryData(key, { items: [message('m1')], total: 1, limit: 50 });
    applyLiveMessageEffects({
      queryClient,
      selectedId: 'c1',
      viewerAgentId: null,
      result: {},
      event: {
        type: 'conversation.message.updated',
        conversationId: 'c1',
        occurredAt: createdAt,
        data: { message: message('m-missing') },
      },
    });
    const cached = queryClient.getQueryData<{ items: { id: string }[] }>(key);
    expect(cached?.items.map((item) => item.id)).toEqual(['m1']);
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: key });
  });
});
