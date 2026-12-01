export type ConversationStatus =
  | 'bot'
  | 'waiting_human'
  | 'assigned'
  | 'closed'
  | 'paused';

export type ConversationChannel = 'whatsapp' | 'simulator';
export type ConversationProvider = 'twilio' | 'internal';

export interface ConversationLastMessage {
  body: string;
  direction: 'inbound' | 'outbound';
  senderType: 'user' | 'bot' | 'agent' | 'system';
  createdAt: string;
}

export interface ConversationHumanHandoff {
  id: string;
  status: string;
  reason: string | null;
  requestedBy: string;
  requestedAt: string;
  assignedAgentId?: string | null;
  assignedAt?: string | null;
  resolvedAt?: string | null;
}

export interface InboxConversationItem {
  id: string;
  channel: ConversationChannel;
  provider: ConversationProvider;
  phoneNumber: string | null;
  displayName: string | null;
  contactEmail?: string | null;
  status: ConversationStatus;
  assignedAgentId: string | null;
  statusVersion?: number | null;
  canTakeover?: boolean;
  canReturnToBot?: boolean;
  canForceReturn?: boolean;
  takeoverBlock?: string | null;
  reentryStatus?: string | null;
  botPaused?: boolean;
  assignedAgentLabel?: string | null;
  canReassign?: boolean;
  currentFlowId: string | null;
  currentFlowVersion: string | null;
  currentNodeKey: string | null;
  lastMessageAt: string | null;
  startedAt: string;
  closedAt: string | null;
  lastMessage: ConversationLastMessage | null;
  humanHandoff: ConversationHumanHandoff | null;
}

export interface ConversationListResponse {
  items: InboxConversationItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface ConversationSessionDetail {
  id: string;
  flowId: string;
  flowVersion: string | null;
  currentNodeKey: string | null;
  status: string;
  history: string[];
  variables: Record<string, unknown>;
  startedAt: string;
  updatedAt: string;
}

export interface ConversationDetailResponse {
  conversation: Omit<InboxConversationItem, 'lastMessage' | 'humanHandoff'> & {
    lastMessageAt: string | null;
  };
  activeSession: ConversationSessionDetail | null;
  humanHandoff: ConversationHumanHandoff | null;
}

export type ConversationMessageAttachmentStatus =
  | 'pending'
  | 'downloading'
  | 'stored'
  | 'failed';

export interface ConversationMessageAttachment {
  id: string;
  ordinal: number;
  mimeType: string | null;
  byteSize: number | null;
  originalName: string | null;
  status: ConversationMessageAttachmentStatus;
}

export type OutboundDispatchState = 'pending' | 'confirmed' | 'failed' | 'uncertain';

export interface OutboundDispatch {
  state: OutboundDispatchState;
  error?: string | null;
}

export type WhatsappDeliveryStatus =
  | 'queued'
  | 'sending'
  | 'accepted'
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed'
  | 'undelivered';

export interface WhatsappDelivery {
  status: WhatsappDeliveryStatus;
  errorCode?: string | null;
  errorMessage?: string | null;
  statusAt?: string | null;
}

export interface ConversationMessage {
  id: string;
  conversationId: string;
  direction: 'inbound' | 'outbound';
  senderType: 'user' | 'bot' | 'agent' | 'system';
  body: string;
  provider: string;
  providerMessageId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  attachments?: ConversationMessageAttachment[];
  dispatch?: OutboundDispatch | null;
  whatsappDelivery?: WhatsappDelivery | null;
}

export interface ConversationMessagesResponse {
  items: ConversationMessage[];
  total?: number;
  limit: number;
  offset?: number;
  order?: string;
  mode?: 'tail' | 'around' | 'before' | 'after' | string;
  hasMoreBefore?: boolean;
  hasMoreAfter?: boolean;
  focusMessageId?: string;
  anchorMessageId?: string;
}

export interface ConversationSearchContactHit {
  conversationId: string;
  displayName: string | null;
  phoneNumber: string | null;
  matchKind: 'phone' | 'name' | string;
  lastMessageAt: string | null;
}

export interface ConversationSearchMessageHit {
  conversationId: string;
  messageId: string;
  displayName: string | null;
  phoneNumber?: string | null;
  direction: ConversationMessage['direction'];
  senderType: ConversationMessage['senderType'];
  createdAt: string;
  snippet: string;
  /** Coordenadas sobre `snippet` (no sobre el body completo). */
  highlightStart: number;
  /** Coordenadas sobre `snippet` (no sobre el body completo). */
  highlightEnd: number;
}

export interface ConversationGlobalSearchResponse {
  contacts: {
    items: ConversationSearchContactHit[];
    nextCursor: string | null;
  };
  messages: {
    items: ConversationSearchMessageHit[];
    nextCursor: string | null;
  };
}

export interface ConversationIntraSearchResponse {
  items: ConversationSearchMessageHit[];
  nextCursor: string | null;
}

export interface ConversationMessageHighlight {
  messageId: string;
  start: number;
  end: number;
}

export interface ConversationAttentionTransition {
  id: string;
  transitionType: string;
  createdAt: string;
  previousStatus: string | null;
  newStatus: string | null;
  outcome: string | null;
  reasonCode: string | null;
  actorKind: string | null;
  actorAgentId: string | null;
  correlationId: string | null;
  reentryArmed: boolean | null;
  resolvedHandoffCount: number | null;
}

export interface ConversationAttentionTransitionsResponse {
  items: ConversationAttentionTransition[];
  limit: number;
  offset: number;
}

export interface ConversationListFilters {
  status?: ConversationStatus | '';
  channel?: ConversationChannel | '';
  provider?: ConversationProvider | '';
  search?: string;
  reentryPending?: boolean;
  limit?: number;
  offset?: number;
  sort?: string;
}
