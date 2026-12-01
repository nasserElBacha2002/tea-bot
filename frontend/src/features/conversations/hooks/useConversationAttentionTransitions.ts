import { useQuery } from '@tanstack/react-query';
import { conversationsApi } from '../api/conversationsApi';
import { conversationKeys } from './useConversations';

export function useConversationAttentionTransitions(conversationId: string | null | undefined) {
  return useQuery({
    queryKey: [...conversationKeys.detail(conversationId ?? ''), 'attention-transitions'] as const,
    queryFn: () => conversationsApi.getAttentionTransitions(conversationId!),
    enabled: Boolean(conversationId),
    staleTime: 30_000,
  });
}