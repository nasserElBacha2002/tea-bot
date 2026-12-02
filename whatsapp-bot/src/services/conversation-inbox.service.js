import conversationRepository from '../repositories/conversation.repository.js';
import auditLogRepository from '../repositories/audit-log.repository.js';
import conversationMessageRepository from '../repositories/conversation-message.repository.js';
import conversationSearchRepository from '../repositories/conversation-search.repository.js';
import conversationSessionRepository from '../repositories/conversation-session.repository.js';
import humanHandoffRepository from '../repositories/human-handoff.repository.js';
import conversationService from './conversation.service.js';
import conversationBotLifecycleService from './conversation-bot-lifecycle.service.js';
import sessionService from './session.service.js';
import { ensureConversationDbReady } from '../db/conversation-db-health.js';
import { withTransaction } from '../db/index.js';
import {
  mapConversationPublic,
  mapHumanHandoffPublic,
  mapLastMessagePublic,
  mapMessagePublic,
  mapSessionPublic,
} from '../utils/conversation-inbox.mapper.js';
import {
  notifyConversationAssigned,
  notifyConversationMessageCreated,
  notifyConversationReturnedToBot,
  notifyConversationUpdated,
} from '../realtime/conversation-live.notify.js';
import { validateContactName } from '../utils/contact-name.js';
import { agentsMatch } from '../utils/agent-identity.js';
import { canTakeoverConversation } from '../auth/roles.js';
import {
  RETURN_TO_BOT_BODY,
  RETURN_TO_BOT_EVENT,
} from '../utils/conversation-reentry-policy.js';
import conversationTakeoverService, {
  actorFromAdminUser,
  isManualTakeoverEnabled,
} from './conversation-takeover.service.js';
import agentOutboundSendService from './agent-outbound-send.service.js';
import {
  OUTCOMES,
  REASON_CODES,
  TRANSITION_TYPES,
  ensureCorrelationId,
  logAttentionTransition,
  outcomeFromError,
} from './conversation-attention-transition-log.js';
import { createHttpAppError } from '../utils/http-app-error.js';
import {
  hydrateMessagesPublic,
  parseConversationMessagesQuery,
  parsePositiveInt,
} from './conversation-inbox/messages-query.js';
import {
  HUMAN_REPLY_STATUSES,
  humanAttentionReplyAllowed,
  parseListFilters,
  withAttention,
} from './conversation-inbox/filters.js';
import {
  resolveInboxAttachmentFile,
  streamInboxAttachmentToResponse,
} from './conversation-inbox/attachments.js';

const appError = createHttpAppError;

function requireReturnActor(actor) {
  if (!actor?.agentId || !canTakeoverConversation(actor.role)) {
    throw appError(
      'FORBIDDEN',
      'No tenés permiso para devolver esta conversación al bot.',
      403,
    );
  }
  return actor;
}

export class ConversationInboxService {
  async ensureReady() {
    await ensureConversationDbReady();
  }

  async listInboxConversations(query = {}, actor = null) {
    await this.ensureReady();
    const filters = parseListFilters(query);
    const viewer = actor?.agentId ? actor : actorFromAdminUser(actor);

    const [items, total] = await Promise.all([
      conversationRepository.listConversations(filters),
      conversationRepository.countConversations(filters),
    ]);

    const ids = items.map((c) => c.id);
    const [lastMessages, handoffs] = await Promise.all([
      conversationMessageRepository.getLastMessageByConversationIds(ids),
      humanHandoffRepository.listLatestByConversationIds(ids),
    ]);

    const limit = Math.min(Math.max(Number(filters.limit) || 25, 1), 100);
    const offset = Math.max(Number(filters.offset) || 0, 0);

    return {
      items: items.map((row) => {
        const lastMsg = lastMessages.get(row.id);
        const handoff = handoffs.get(row.id);
        return {
          ...withAttention(row, viewer),
          lastMessage: mapLastMessagePublic(lastMsg),
          humanHandoff: mapHumanHandoffPublic(handoff),
        };
      }),
      total,
      limit,
      offset,
    };
  }

  async getConversationDetail(conversationId, actor = null) {
    await this.ensureReady();
    const conversation = await conversationRepository.getConversationById(conversationId);
    if (!conversation) {
      throw appError('NOT_FOUND', 'Conversación no encontrada', 404);
    }
    const viewer = actor?.agentId ? actor : actorFromAdminUser(actor);

    const [activeSession, humanHandoff] = await Promise.all([
      conversationSessionRepository.findLatestOpenByConversationId(conversationId),
      humanHandoffRepository.findLatestByConversationId(conversationId),
    ]);

    return {
      conversation: withAttention(conversation, viewer),
      activeSession: mapSessionPublic(activeSession),
      humanHandoff: mapHumanHandoffPublic(humanHandoff),
    };
  }

  async getAttentionTransitions(conversationId, query = {}) {
    await this.ensureReady();
    const conversation = await conversationRepository.getConversationById(conversationId);
    if (!conversation) {
      throw appError('NOT_FOUND', 'Conversación no encontrada', 404);
    }
    const limit = Math.min(Math.max(Number(query.limit) || 50, 1), 100);
    const offset = Math.max(Number(query.offset) || 0, 0);
    const items = await auditLogRepository.listConversationAttentionTransitions(conversationId, {
      limit,
      offset,
    });
    return { items, limit, offset };
  }

  async getConversationMessages(conversationId, query = {}) {
    await this.ensureReady();
    const conversation = await conversationRepository.getConversationById(conversationId);
    if (!conversation) {
      throw appError('NOT_FOUND', 'Conversación no encontrada', 404);
    }

    const {
      limit,
      offset,
      order,
      aroundMessageId,
      beforeMessageId,
      afterMessageId,
      tail,
    } = parseConversationMessagesQuery(query);

    if (aroundMessageId) {
      const before = parsePositiveInt(query.before, { fallback: 40, min: 0, max: 100 });
      const after = parsePositiveInt(query.after, { fallback: 40, min: 0, max: 100 });
      const window = await conversationSearchRepository.listAroundMessage(
        conversationId,
        aroundMessageId,
        { before, after },
      );
      if (!window) {
        throw appError('NOT_FOUND', 'Mensaje no encontrado en esta conversación', 404);
      }
      const items = await hydrateMessagesPublic(window.items);
      return {
        items,
        focusMessageId: window.focusMessageId,
        hasMoreBefore: window.hasMoreBefore,
        hasMoreAfter: window.hasMoreAfter,
        mode: 'around',
        limit: before + after + 1,
      };
    }

    if (beforeMessageId) {
      const pageLimit = parsePositiveInt(query.limit, { fallback: 50, min: 1, max: 100 });
      const page = await conversationSearchRepository.listBeforeMessage(
        conversationId,
        beforeMessageId,
        pageLimit,
      );
      if (!page) {
        throw appError('NOT_FOUND', 'Mensaje no encontrado en esta conversación', 404);
      }
      const items = await hydrateMessagesPublic(page.items);
      return {
        items,
        hasMoreBefore: page.hasMoreBefore,
        mode: 'before',
        anchorMessageId: beforeMessageId,
        limit: pageLimit,
      };
    }

    if (afterMessageId) {
      const pageLimit = parsePositiveInt(query.limit, { fallback: 50, min: 1, max: 100 });
      const page = await conversationSearchRepository.listAfterMessage(
        conversationId,
        afterMessageId,
        pageLimit,
      );
      if (!page) {
        throw appError('NOT_FOUND', 'Mensaje no encontrado en esta conversación', 404);
      }
      const items = await hydrateMessagesPublic(page.items);
      return {
        items,
        hasMoreAfter: page.hasMoreAfter,
        mode: 'after',
        anchorMessageId: afterMessageId,
        limit: pageLimit,
      };
    }

    if (tail) {
      const tailLimit = Math.min(limit, 500);
      const { items: messages, hasMoreBefore } = await conversationMessageRepository.listLatestTail(
        conversationId,
        tailLimit,
      );
      const items = await hydrateMessagesPublic(messages);
      return {
        items,
        hasMoreBefore,
        limit: tailLimit,
        offset: 0,
        order: 'asc',
        mode: 'tail',
      };
    }

    const [messages, total] = await Promise.all([
      conversationMessageRepository.listByConversationId(conversationId, { limit, offset, order }),
      conversationMessageRepository.countByConversationId(conversationId),
    ]);

    return {
      items: await hydrateMessagesPublic(messages),
      total,
      limit,
      offset,
      order,
    };
  }

  async openMessageAttachmentContent(conversationId, messageId, attachmentId, options = {}) {
    await this.ensureReady();
    return resolveInboxAttachmentFile(conversationId, messageId, attachmentId, options);
  }

  async streamMessageAttachmentContent(conversationId, messageId, attachmentId, res, options = {}) {
    await this.ensureReady();
    const file = await resolveInboxAttachmentFile(conversationId, messageId, attachmentId, options);
    return streamInboxAttachmentToResponse(file, res);
  }

  async claimConversation(conversationId, agentId, actor = null) {
    await this.ensureReady();
    if (isManualTakeoverEnabled()) {
      const viewer = actorFromAdminUser(actor);
      if (!viewer) {
        throw appError('FORBIDDEN', 'No tenés permiso para tomar conversaciones.', 403);
      }
      return conversationTakeoverService.takeover({
        conversationId,
        actor: viewer,
      });
    }
    const conversation = await conversationRepository.getConversationById(conversationId);
    if (!conversation) {
      throw appError('NOT_FOUND', 'Conversación no encontrada', 404);
    }
    if (conversation.status === 'closed') {
      throw appError(
        'CONVERSATION_CLOSED',
        'No se puede tomar una conversación cerrada',
        409,
      );
    }
    if (conversation.status === 'bot') {
      throw appError(
        'CONVERSATION_BOT_ACTIVE',
        'El bot está activo en esta conversación. No se puede tomar sin derivación humana.',
        409,
      );
    }
    if (conversation.status === 'assigned' || conversation.status === 'paused') {
      return { conversation: mapConversationPublic(conversation) };
    }
    if (conversation.status !== 'waiting_human') {
      throw appError(
        'INVALID_STATE',
        'Solo se pueden tomar conversaciones en espera de humano',
        409,
      );
    }

    const correlationId = ensureCorrelationId();
    const updated = await this._assignConversationToAgent(conversationId, agentId, conversation, correlationId);
    return { conversation: mapConversationPublic(updated) };
  }

  async _assignConversationToAgent(conversationId, agentId, snapshotBefore = null, correlationId = null) {
    const startedAt = Date.now();
    const previousStatus = snapshotBefore?.status ?? null;
    const correlation = ensureCorrelationId(correlationId);
    try {
      const updated = await conversationService.markAssigned(conversationId, agentId);
      let handoff = await humanHandoffRepository.findPendingByConversationId(conversationId);
      if (handoff) {
        await humanHandoffRepository.updateHandoff(handoff.id, {
          status: 'assigned',
          assignedAgentId: agentId,
          assignedAt: new Date(),
        });
      } else {
        handoff = await humanHandoffRepository.findLatestByConversationId(conversationId);
        if (handoff && ['pending', 'assigned'].includes(handoff.status)) {
          await humanHandoffRepository.updateHandoff(handoff.id, {
            status: 'assigned',
            assignedAgentId: agentId,
            assignedAt: new Date(),
          });
        }
      }

      notifyConversationAssigned(updated, handoff);
      const alreadyAssignedToSameAgent = snapshotBefore?.status === 'assigned'
        && agentsMatch(snapshotBefore?.assignedAgentId, agentId)
        && updated?.status === 'assigned';
      const transitionApplied = !alreadyAssignedToSameAgent
        && previousStatus === 'waiting_human'
        && updated?.status === 'assigned';
      logAttentionTransition({
        transitionType: TRANSITION_TYPES.legacyAssign,
        outcome: transitionApplied ? OUTCOMES.confirmed : OUTCOMES.idempotentReplay,
        conversationId,
        handoffId: handoff?.id ?? null,
        correlationId: correlation,
        previousStatus,
        newStatus: updated?.status ?? 'assigned',
        reasonCode: REASON_CODES.waitingHumanClaim,
        actorKind: 'operator',
        actorAgentId: agentId,
        statusVersion: updated?.statusVersion ?? null,
        durationMs: Date.now() - startedAt,
      });
      return updated;
    } catch (error) {
      const { outcome, errorCode } = outcomeFromError(error);
      logAttentionTransition({
        transitionType: TRANSITION_TYPES.legacyAssign,
        outcome,
        conversationId,
        correlationId: correlation,
        previousStatus,
        newStatus: previousStatus,
        reasonCode: REASON_CODES.waitingHumanClaim,
        actorKind: 'operator',
        actorAgentId: agentId,
        errorCode,
        durationMs: Date.now() - startedAt,
      });
      throw error;
    }
  }

  async sendAgentMessage(conversationId, body, agentId, actor = null, options = {}) {
    const ctx = await this._buildAgentOutboundContext(conversationId, agentId, actor);
    if (Array.isArray(options.attachments) && options.attachments.length > 0) {
      return agentOutboundSendService.sendBatch(ctx, {
        body,
        attachments: options.attachments,
        batchClientRequestId: options.batchClientRequestId || options.clientRequestId || null,
      });
    }

    const hasAttachment = Boolean(
      options.attachment?.contentBase64
      || options.attachment?.buffer
      || options.attachment?.mimeType,
    );
    if (hasAttachment) {
      const result = await agentOutboundSendService.sendSingleItem(ctx, {
        body,
        attachment: options.attachment,
        clientRequestId: options.clientRequestId || options.attachment?.clientRequestId,
        includeBody: true,
      });
      if (!result.ok) {
        throw appError(
          result.error?.code || 'TWILIO_SEND_FAILED',
          result.error?.message || 'No se pudo enviar el archivo.',
          502,
          { deliveryState: result.deliveryState, message: result.message },
        );
      }
      return {
        message: result.message,
        conversation: result.conversation,
        idempotent: result.idempotent,
      };
    }

    return agentOutboundSendService.sendTextOnly(ctx, {
      body,
      clientRequestId: options.clientRequestId,
    });
  }

  async _buildAgentOutboundContext(conversationId, agentId, actor) {
    if (isManualTakeoverEnabled()) {
      return this._buildOwnedAgentOutboundContext(conversationId, actor);
    }
    return this._buildSharedAgentOutboundContext(conversationId, agentId);
  }

  async _buildOwnedAgentOutboundContext(conversationId, actor) {
    await this.ensureReady();
    const viewer = actorFromAdminUser(actor);
    if (!viewer) {
      throw appError('FORBIDDEN', 'No tenés permiso para responder esta conversación.', 403);
    }

    let conversation = await conversationRepository.getConversationById(conversationId);
    if (!conversation) throw appError('NOT_FOUND', 'Conversación no encontrada', 404);
    if (conversation.status === 'closed') {
      throw appError('CONVERSATION_CLOSED', 'No se puede responder una conversación cerrada', 409);
    }
    if (conversation.status === 'bot') {
      throw appError(
        'CONVERSATION_BOT_ACTIVE',
        'Para responder, primero tomá la conversación o derivá al equipo humano',
        409,
      );
    }
    if (conversation.status === 'waiting_human') {
      await conversationTakeoverService.takeover({ conversationId, actor: viewer });
      conversation = await conversationRepository.getConversationById(conversationId);
    }

    const authorized = await withTransaction(async (transaction) => {
      const locked = await conversationRepository.findByIdForUpdate(conversationId, { transaction });
      if (!locked) throw appError('NOT_FOUND', 'Conversación no encontrada', 404);
      if (!humanAttentionReplyAllowed(locked, viewer)) {
        throw appError(
          'CONVERSATION_OWNED',
          'La conversación ya está asignada a otro agente.',
          409,
          { assignedAgentId: locked.assignedAgentId },
        );
      }
      return locked;
    });

    return {
      conversation: authorized,
      actorAgentId: viewer.agentId,
      viewer,
      touchConversationInTransaction: async (id, ctx, { transaction } = {}) => {
        const locked = await conversationRepository.findByIdForUpdate(id, { transaction });
        const stillReplyable = Boolean(locked) && humanAttentionReplyAllowed(locked, ctx.viewer);
        return conversationRepository.updateConversation(
          id,
          stillReplyable
            ? { status: 'assigned', assignedAgentId: locked.assignedAgentId, lastMessageAt: new Date() }
            : { lastMessageAt: new Date() },
          { transaction },
        ) || locked;
      },
      touchConversationAfterSend: async (id, ctx) => {
        const current = await conversationRepository.getConversationById(id);
        const stillReplyable = Boolean(current) && humanAttentionReplyAllowed(current, ctx.viewer);
        return conversationRepository.updateConversation(
          id,
          stillReplyable
            ? { status: 'assigned', assignedAgentId: current.assignedAgentId, lastMessageAt: new Date() }
            : { lastMessageAt: new Date() },
        ) || current;
      },
    };
  }

  async _buildSharedAgentOutboundContext(conversationId, agentId) {
    await this.ensureReady();
    let conversation = await conversationRepository.getConversationById(conversationId);
    if (!conversation) {
      throw appError('NOT_FOUND', 'Conversación no encontrada', 404);
    }
    if (conversation.status === 'closed') {
      throw appError(
        'CONVERSATION_CLOSED',
        'No se puede responder una conversación cerrada',
        409,
      );
    }
    if (conversation.status === 'bot') {
      throw appError(
        'CONVERSATION_BOT_ACTIVE',
        'Para responder, primero tomá la conversación o derivá al equipo humano',
        409,
      );
    }

    if (conversation.status === 'waiting_human') {
      const claimed = await this.claimConversation(conversationId, agentId, null);
      conversation = await conversationRepository.getConversationById(claimed.conversation.id);
    }

    if (!HUMAN_REPLY_STATUSES.has(conversation.status)) {
      throw appError('INVALID_STATE', 'Estado de conversación no compatible con respuesta manual', 409);
    }

    const patchAssigned = {
      status: 'assigned',
      assignedAgentId: agentId,
      lastMessageAt: new Date(),
    };

    return {
      conversation,
      actorAgentId: agentId,
      touchConversationInTransaction: async (id, _ctx, { transaction } = {}) =>
        conversationRepository.updateConversation(id, patchAssigned, { transaction }) || conversation,
      touchConversationAfterSend: async (id) =>
        conversationRepository.updateConversation(id, patchAssigned) || conversation,
    };
  }

  async _returnConversationToBot(conversationId, {
    resolutionNote = null,
    systemMessage = RETURN_TO_BOT_BODY,
    generatedBy = 'agent_inbox',
    actor = null,
  } = {}) {
    const conversation = await conversationRepository.getConversationById(conversationId);
    if (!conversation) {
      throw appError('NOT_FOUND', 'Conversación no encontrada', 404);
    }

    const correlationId = ensureCorrelationId();
    const reasonCode = generatedBy === 'agent_inbox_close'
      ? REASON_CODES.inboxClose
      : REASON_CODES.inboxReturn;
    const { conversation: updated } = await conversationBotLifecycleService.returnConversationToBot(
      conversation,
      {
        resolutionNote,
        actor,
        takeoverEnabled: isManualTakeoverEnabled(),
        correlationId,
        reasonCode,
      },
    );

    await conversationMessageRepository.createMessage({
      conversationId,
      direction: 'outbound',
      senderType: 'system',
      body: systemMessage,
      provider: conversation.provider,
      metadataJson: { event: RETURN_TO_BOT_EVENT, generatedBy },
    });

    const result = { conversation: mapConversationPublic(updated) };
    notifyConversationReturnedToBot(updated);
    return result;
  }

  async closeConversation(conversationId, resolutionNote = null, actor = null) {
    await this.ensureReady();
    requireReturnActor(actor);
    return this._returnConversationToBot(conversationId, {
      resolutionNote,
      generatedBy: 'agent_inbox_close',
      actor,
    });
  }

  async _isSeedConversation(conversationId) {
    const messages = await conversationMessageRepository.listByConversationId(
      conversationId,
      { limit: 1, offset: 0, order: 'asc' },
    );
    if (messages[0]?.metadataJson?.seed === true) return true;
    const conv = await conversationRepository.getConversationById(conversationId);
    return conv?.externalUserId?.startsWith('SIM-') ?? false;
  }

  async updateConversationContact(conversationId, rawName) {
    await this.ensureReady();
    const conversation = await conversationRepository.getConversationById(conversationId);
    if (!conversation) {
      throw appError('NOT_FOUND', 'Conversación no encontrada', 404);
    }

    const displayName = rawName === null || rawName === undefined
      ? null
      : validateContactName(rawName);

    const updated = await conversationRepository.updateConversation(conversationId, {
      displayName,
    });

    if (displayName && conversation.phoneNumber) {
      await conversationRepository.syncDisplayNameByPhoneAndChannel(
        conversation.phoneNumber,
        conversation.channel,
        displayName,
      );
    }

    notifyConversationUpdated(updated);

    return {
      conversationId: updated.id,
      phone: updated.phoneNumber ?? null,
      contactName: updated.displayName ?? null,
      displayName: updated.displayName ?? null,
      conversation: mapConversationPublic(updated),
    };
  }

  async returnConversationToBot(conversationId, actor = null) {
    await this.ensureReady();
    requireReturnActor(actor);
    return this._returnConversationToBot(conversationId, {
      systemMessage: 'Conversación devuelta al bot.',
      generatedBy: 'agent_inbox_return_to_bot',
      actor,
    });
  }
}

const conversationInboxService = new ConversationInboxService();
export default conversationInboxService;
export { parseListFilters };
