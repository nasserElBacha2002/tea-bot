import { describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { applyCreatedConversation } from './conversationLiveCreatedReducer';
import type { LiveReduceContext } from './conversationLiveReduceContext';

describe('applyCreatedConversation', () => {
  it('marca conversación nueva y refresca la lista si no viene el snapshot', () => {
    const queryClient = new QueryClient();
    const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries');
    const result: LiveReduceContext['result'] = {};
    applyCreatedConversation({
      queryClient,
      selectedId: 'other',
      viewerAgentId: null,
      result,
      event: {
        type: 'conversation.created',
        conversationId: 'c-new',
        occurredAt: '2026-05-22T10:00:00.000Z',
        data: {
          message: {
            id: 'm1',
            conversationId: 'c-new',
            direction: 'inbound',
            senderType: 'user',
            body: 'hola',
            provider: 'internal',
            providerMessageId: null,
            metadata: null,
            createdAt: '2026-05-22T10:00:00.000Z',
          },
        },
      },
    });
    expect(result.newConversationId).toBe('c-new');
    expect(result.unreadConversationId).toBe('c-new');
    expect(invalidateQueries).toHaveBeenCalled();
  });
});
