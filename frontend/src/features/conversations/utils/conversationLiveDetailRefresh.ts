import type { InboxConversationItem } from '../types/conversation.types';

export function liveEventNeedsDetailRefresh(
  conv: Pick<
    InboxConversationItem,
    'status' | 'takeoverBlock' | 'assignedAgentLabel' | 'canReturnToBot' | 'canForceReturn'
  > | undefined,
): boolean {
  if (!conv) return false;
  if (conv.status !== 'assigned' && conv.status !== 'paused' && conv.status !== 'waiting_human') return false;
  return conv.takeoverBlock == null
    || conv.assignedAgentLabel == null
    || conv.canReturnToBot == null
    || conv.canForceReturn == null;
}
