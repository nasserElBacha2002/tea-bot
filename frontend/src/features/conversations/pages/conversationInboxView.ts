import type { InboxConversationItem } from '../types/conversation.types';
import { extractApiError } from '../../../utils/apiError';
import { isConversationDerivedUnread } from '../utils/conversationUnread';

type ApiErrorInfo = ReturnType<typeof extractApiError>;

export function deriveInboxUnreadIds(input: {
  listItems: InboxConversationItem[];
  unreadIds: Set<string>;
  unreadCounts: Record<string, number>;
  selectedId: string | null;
  getReadAt: (id: string) => string | null;
}) {
  const next = new Set(input.unreadIds);
  for (const item of input.listItems) {
    if (item.status === 'closed') continue;
    if (input.selectedId === item.id) continue;
    if ((input.unreadCounts[item.id] ?? 0) > 0 || input.unreadIds.has(item.id)) {
      next.add(item.id);
      continue;
    }
    if (isConversationDerivedUnread(item, input.getReadAt(item.id))) next.add(item.id);
  }
  return next;
}

export function summarizeInboxUnread(input: {
  listItems: InboxConversationItem[];
  unreadCounts: Record<string, number>;
  derivedUnreadIds: Set<string>;
  newConversationIds: Set<string>;
}) {
  let unread = 0;
  let waiting = 0;
  for (const item of input.listItems) {
    const count = input.unreadCounts[item.id] ?? 0;
    const isUnread = count > 0 || input.derivedUnreadIds.has(item.id) || input.newConversationIds.has(item.id);
    if (!isUnread || item.status === 'closed') continue;
    unread += count > 0 ? count : 1;
    if (item.status === 'waiting_human') waiting += 1;
  }
  return { unread, waiting };
}

const PERSISTENCE_CODES = new Set([
  'CONVERSATION_PERSISTENCE_UNAVAILABLE',
  'DB_CONNECTION_FAILED',
  'DB_ENV_MISSING',
]);

export function isConversationPersistenceFailure(info: ApiErrorInfo | null) {
  if (!info) return false;
  return PERSISTENCE_CODES.has(info.code) || info.status === 503;
}

export function describeListLoadError(error: unknown, isError: boolean, persistenceFailure: boolean) {
  if (!isError || persistenceFailure) return null;
  return error instanceof Error ? error.message : 'Error al cargar conversaciones';
}

export function describeDetailLoadError(error: unknown, isError: boolean) {
  if (!isError) return null;
  const info = extractApiError(error);
  if (info.status === 404 || info.code === 'NOT_FOUND') return 'Conversación no encontrada';
  if (info.status === 401 || info.status === 403) return info.message;
  return error instanceof Error ? error.message : 'Error al cargar detalle';
}

export function describeMessagesError(error: unknown) {
  if (!error) return null;
  return error instanceof Error ? error.message : 'Error al cargar mensajes';
}

const REFRESH_AFTER_ACTION = new Set([
  'CONVERSATION_OWNED',
  'STATUS_VERSION_CONFLICT',
  'IDEMPOTENCY_STALE',
]);

export function shouldRefreshAfterActionFailure(info: ApiErrorInfo) {
  return info.status === 409 || REFRESH_AFTER_ACTION.has(info.code);
}
