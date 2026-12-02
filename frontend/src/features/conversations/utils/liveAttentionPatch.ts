import type { InboxConversationItem } from '../types/conversation.types';

type AttentionExisting = {
  canTakeover?: boolean;
  canReturnToBot?: boolean;
  canForceReturn?: boolean;
  assignedAgentId?: string | null;
  assignedAgentLabel?: string | null;
  takeoverBlock?: string | null;
} | undefined;

type AttentionConversation = Pick<
  InboxConversationItem,
  | 'status'
  | 'canTakeover'
  | 'canReturnToBot'
  | 'canForceReturn'
  | 'botPaused'
  | 'assignedAgentLabel'
  | 'assignedAgentId'
  | 'statusVersion'
  | 'takeoverBlock'
>;

function sameAgent(left?: string | null, right?: string | null) {
  const a = left?.trim().toLowerCase();
  const b = right?.trim().toLowerCase();
  return Boolean(a && b && a === b);
}

function applyCanTakeover(
  patch: Partial<InboxConversationItem>,
  existing: AttentionExisting,
  conv: AttentionConversation,
) {
  if (conv.canTakeover != null) patch.canTakeover = conv.canTakeover;
  else if (
    existing?.canTakeover
    && (conv.status === 'assigned' || conv.status === 'closed' || conv.status === 'paused')
  ) {
    patch.canTakeover = false;
  }
}

function applyAssignedTakeoverBlock(
  patch: Partial<InboxConversationItem>,
  existing: AttentionExisting,
  conv: AttentionConversation,
  viewerAgentId?: string | null,
) {
  if (
    (conv.status === 'assigned' || conv.status === 'paused')
    && conv.takeoverBlock == null
  ) {
    patch.canTakeover = false;
    if (existing?.takeoverBlock === 'disabled') {
      patch.takeoverBlock = 'disabled';
    } else if (sameAgent(viewerAgentId, conv.assignedAgentId)) {
      patch.takeoverBlock = 'already_owner';
    } else if (viewerAgentId && conv.assignedAgentId) {
      patch.takeoverBlock = 'shared_inbox';
      patch.canReturnToBot = true;
    } else {
      patch.takeoverBlock = existing?.canTakeover ? 'shared_inbox' : existing?.takeoverBlock;
      if (patch.takeoverBlock === 'shared_inbox') patch.canReturnToBot = true;
    }
  }
}

function applyBotPaused(patch: Partial<InboxConversationItem>, conv: AttentionConversation) {
  if (conv.botPaused != null) patch.botPaused = conv.botPaused;
  else if (patch.canTakeover === false && conv.status !== 'closed') patch.botPaused = true;
}

function applyReturnAndAssignee(
  patch: Partial<InboxConversationItem>,
  existing: AttentionExisting,
  conv: AttentionConversation,
) {
  const assigneeChanged = Boolean(
    conv.assignedAgentId
    && existing?.assignedAgentId
    && !sameAgent(conv.assignedAgentId, existing.assignedAgentId),
  );
  const sharedInbox = existing?.takeoverBlock === 'disabled' || conv.takeoverBlock === 'disabled';
  if (conv.canReturnToBot != null) patch.canReturnToBot = conv.canReturnToBot;
  else if (conv.status === 'bot' || conv.status === 'closed') patch.canReturnToBot = false;
  else if (
    !sharedInbox
    && patch.takeoverBlock !== 'shared_inbox'
    && (conv.status === 'assigned' || conv.status === 'paused' || conv.status === 'waiting_human')
  ) {
    patch.canReturnToBot = false;
  }
  if (conv.canForceReturn != null) patch.canForceReturn = conv.canForceReturn;
  else if (!sharedInbox) patch.canForceReturn = false;
  if (conv.assignedAgentLabel != null && !assigneeChanged) {
    patch.assignedAgentLabel = conv.assignedAgentLabel;
  } else if (assigneeChanged) {
    patch.assignedAgentLabel = conv.assignedAgentLabel ?? null;
  }
}

export function liveAttentionPatch(
  existing: AttentionExisting,
  conv: AttentionConversation,
  viewerAgentId?: string | null,
): Partial<InboxConversationItem> {
  const patch: Partial<InboxConversationItem> = {};
  applyCanTakeover(patch, existing, conv);
  applyAssignedTakeoverBlock(patch, existing, conv, viewerAgentId);
  applyBotPaused(patch, conv);
  applyReturnAndAssignee(patch, existing, conv);
  if (conv.statusVersion != null) patch.statusVersion = conv.statusVersion;
  if (conv.takeoverBlock != null) patch.takeoverBlock = conv.takeoverBlock;
  return patch;
}
