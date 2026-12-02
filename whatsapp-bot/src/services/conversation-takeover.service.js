import crypto from 'crypto';
import { withTransaction } from '../db/index.js';
import conversationRepository from '../repositories/conversation.repository.js';
import conversationOperationRequestRepository from '../repositories/conversation-operation-request.repository.js';
import auditLogRepository from '../repositories/audit-log.repository.js';
import conversationSessionRepository from '../repositories/conversation-session.repository.js';
import conversationMessageRepository from '../repositories/conversation-message.repository.js';
import humanHandoffRepository from '../repositories/human-handoff.repository.js';
import sessionService from './session.service.js';
import { notifyConversationAssigned } from '../realtime/conversation-live.notify.js';
import {
  mapConversationPublic,
  mapHumanHandoffPublic,
} from '../utils/conversation-inbox.mapper.js';
import { agentsMatch, resolveEnabledPanelAgent } from '../utils/agent-identity.js';
import {
  canReassignConversation,
  canTakeoverConversation,
} from '../auth/roles.js';
import { isManualTakeoverEnabled } from '../utils/manual-takeover-flag.js';
import {
  ERROR_CODES,
  OUTCOMES,
  REASON_CODES,
  TRANSITION_TYPES,
  ensureCorrelationId,
  logAttentionTransition,
  logAuxiliaryAttentionEvent,
  outcomeFromError,
} from './conversation-attention-transition-log.js';
import { createHttpAppError } from '../utils/http-app-error.js';
import { TAKEOVER_BLOCK_SHARED_INBOX } from './conversation-takeover/constants.js';
import {
  attentionCommitFields,
  attentionSnapshot,
  reentryStatusOf,
} from './conversation-takeover/snapshot.js';
import { executeTakeoverTransaction } from './conversation-takeover/execute-takeover.js';
import { executeReassignTransaction } from './conversation-takeover/execute-reassign.js';

export { isManualTakeoverEnabled } from '../utils/manual-takeover-flag.js';
export {
  MANUAL_TAKEOVER_EVENT,
  MANUAL_REASSIGN_EVENT,
  TAKEOVER_BLOCK_SHARED_INBOX,
} from './conversation-takeover/constants.js';

const appError = createHttpAppError;

function exclusiveOwner(conversation) {
  return Boolean(conversation?.assignedAgentId)
    && (conversation.status === 'assigned' || conversation.status === 'paused');
}

const RETURNABLE_STATUSES = new Set(['waiting_human', 'assigned', 'paused']);

/**
 * El botón no es la autorización. El cierre vuelve a evaluarla bajo lock.
 * Con la toma apagada, cualquier operador habilitado puede devolver la cola.
 */
export function describeReturnAccess(conversation, actor, { enabled = isManualTakeoverEnabled() } = {}) {
  const permitted = canTakeoverConversation(actor?.role);
  const returnable = RETURNABLE_STATUSES.has(conversation?.status);
  if (!permitted || !returnable) {
    return { canReturnToBot: false, canForceReturn: false };
  }
  if (!enabled || !exclusiveOwner(conversation) || agentsMatch(conversation.assignedAgentId, actor?.agentId)) {
    return { canReturnToBot: true, canForceReturn: false };
  }
  if (canTakeoverConversation(actor?.role)) {
    return { canReturnToBot: true, canForceReturn: false };
  }
  return { canReturnToBot: false, canForceReturn: false };
}

/**
 * Flags que el inbox muestra. La autorización real vuelve a evaluarse en la toma.
 */
export function describeTakeoverAccess(conversation, actor, { enabled = isManualTakeoverEnabled() } = {}) {
  const permitted = canTakeoverConversation(actor?.role);
  const botPaused = conversation?.status === 'assigned' || conversation?.status === 'paused';
  const returnAccess = describeReturnAccess(conversation, actor, { enabled });
  const base = {
    canTakeover: false,
    takeoverBlock: null,
    reentryStatus: reentryStatusOf(conversation),
    botPaused,
    statusVersion: conversation?.statusVersion ?? null,
    ...returnAccess,
    canReassign: Boolean(
      canReassignConversation(actor?.role)
      && botPaused
      && conversation?.assignedAgentId
      && !agentsMatch(conversation.assignedAgentId, actor?.agentId),
    ),
  };

  if (!enabled) return { ...base, takeoverBlock: 'disabled' };
  if (!permitted) return { ...base, takeoverBlock: 'forbidden' };
  if (!conversation) return { ...base, takeoverBlock: 'not_found' };
  if (conversation.status === 'closed') return { ...base, takeoverBlock: 'closed' };

  const hasOwner = Boolean(conversation.assignedAgentId)
    && (conversation.status === 'assigned' || conversation.status === 'paused');
  if (hasOwner && agentsMatch(conversation.assignedAgentId, actor?.agentId)) {
    return { ...base, takeoverBlock: 'already_owner' };
  }
  if (hasOwner) {
    if (canTakeoverConversation(actor?.role)) {
      return { ...base, takeoverBlock: TAKEOVER_BLOCK_SHARED_INBOX };
    }
    return { ...base, takeoverBlock: 'owned_by_other' };
  }

  if (
    conversation.status === 'bot'
    || conversation.status === 'waiting_human'
    || conversation.status === 'paused'
  ) {
    return { ...base, canTakeover: true, takeoverBlock: null };
  }

  return { ...base, takeoverBlock: 'invalid_state' };
}

export function actorFromAdminUser(adminUser) {
  if (!adminUser?.username) return null;
  return resolveEnabledPanelAgent(adminUser.username);
}

/**
 * Toma manual y reasignación. La reasignación no reutiliza la toma para no pisar un dueño.
 */
export class ConversationTakeoverService {
  constructor(deps = {}) {
    this.conversationRepo = deps.conversationRepo || conversationRepository;
    this.sessionRepo = deps.sessionRepo || conversationSessionRepository;
    this.messageRepo = deps.messageRepo || conversationMessageRepository;
    this.handoffRepo = deps.handoffRepo || humanHandoffRepository;
    this.runtimeSession = deps.runtimeSession || sessionService;
    this.runTransaction = deps.runTransaction || withTransaction;
    this.notifyAssigned = deps.notifyAssigned || notifyConversationAssigned;
    this.recordAudit = deps.recordAudit || insertAuditLog;
    this.findOperationRequest = deps.findOperationRequest || findOperationRequestSql;
    this.saveOperationRequest = deps.saveOperationRequest || insertOperationRequestSql;
    this.resolveTargetAgent = deps.resolveTargetAgent || resolveEnabledPanelAgent;
    this.assertSchema = deps.assertSchema || (async () => {
      if (typeof this.conversationRepo.assertTakeoverSchema === 'function') {
        await this.conversationRepo.assertTakeoverSchema();
      }
    });
    this.enabled = deps.enabled || isManualTakeoverEnabled;
    this.logTransition = deps.logTransition || logAttentionTransition;
  }

  _logTakeoverFailure({
    conversationId,
    correlationId,
    actor,
    error,
    startedAt,
    transitionType,
    reasonCode,
  }) {
    const { outcome, errorCode } = outcomeFromError(error);
    this.logTransition({
      transitionType,
      outcome,
      conversationId,
      correlationId,
      reasonCode,
      actorKind: 'operator',
      actorAgentId: actor?.agentId || null,
      errorCode,
      durationMs: Date.now() - startedAt,
    });
  }

  async takeover(input) {
    const startedAt = Date.now();
    const actor = input?.actor || {};
    const conversationId = input?.conversationId;
    const clientRequestId = normalizeRequestId(input.clientRequestId);
    const correlationId = ensureCorrelationId(clientRequestId);

    try {
    if (!canTakeoverConversation(actor.role)) {
      throw appError('FORBIDDEN', 'No tenés permiso para tomar conversaciones.', 403);
    }
    if (!this.enabled()) {
      throw appError(
        'TAKEOVER_DISABLED',
        'La toma manual está desactivada.',
        409,
      );
    }
    await this.assertSchema();
    const requestHash = clientRequestId
      ? hashOperation('takeover', actor, {
        reason: input.reason || null,
        expectedVersion: input.expectedVersion ?? null,
      })
      : null;
    let committed = null;

    const txResult = await this.runTransaction(async (transaction) =>
      executeTakeoverTransaction(this, {
        transaction,
        conversationId,
        actor,
        clientRequestId,
        requestHash,
        expectedVersion: input.expectedVersion,
        reason: input.reason,
        correlationId,
      }));

    committed = txResult.conversation;
    const takeoverConfirmed = txResult.kind === 'taken';
    if (takeoverConfirmed) {
      await this._resetRuntime(committed, { correlationId });
    }
    this.logTransition({
      transitionType: TRANSITION_TYPES.manualTakeover,
      outcome: takeoverConfirmed ? OUTCOMES.confirmed : OUTCOMES.idempotentReplay,
      conversationId,
      correlationId,
      reasonCode: REASON_CODES.manualTakeover,
      actorKind: 'operator',
      durationMs: Date.now() - startedAt,
      ...attentionCommitFields(txResult, committed, actor, takeoverConfirmed),
    });
    this._notify(committed, txResult.handoff, { correlationId });

    return this._publicResult(committed, txResult.handoff, actor, {
      idempotent: txResult.kind !== 'taken',
    });
    } catch (error) {
      this._logTakeoverFailure({
        conversationId,
        correlationId,
        actor,
        error,
        startedAt,
        transitionType: TRANSITION_TYPES.manualTakeover,
        reasonCode: REASON_CODES.manualTakeover,
      });
      throw error;
    }
  }

  /**
   * Cambia el dueño sin devolver la conversación al bot y sin usar la toma.
   */
  async reassign(input) {
    const startedAt = Date.now();
    const actor = input?.actor || {};
    const conversationId = input?.conversationId;
    const correlationId = ensureCorrelationId();

    try {
    if (!canReassignConversation(actor.role)) {
      throw appError('FORBIDDEN', 'No tenés permiso para reasignar conversaciones.', 403);
    }
    if (!this.enabled()) {
      throw appError('TAKEOVER_DISABLED', 'La toma manual está desactivada.', 409);
    }
    await this.assertSchema();

    const reason = String(input?.reason || '').trim();
    if (!reason) {
      throw appError('REASON_REQUIRED', 'La reasignación requiere un motivo.', 400);
    }
    const targetUsername = String(input?.targetUsername || '').trim();
    if (!targetUsername) {
      throw appError('TARGET_REQUIRED', 'Indicá el agente destino.', 400);
    }
    const target = this.resolveTargetAgent(targetUsername);
    if (!target?.enabled || !target.agentId) {
      throw appError(
        'TARGET_AGENT_NOT_FOUND',
        'El agente destino no existe o no está habilitado.',
        404,
      );
    }
    const targetAgentId = target.agentId;

    const txResult = await this.runTransaction(async (transaction) =>
      executeReassignTransaction(this, {
        transaction,
        conversationId,
        actor,
        targetAgentId,
        targetUsername,
        reason,
        correlationId,
      }));

    const committed = txResult.conversation;
    const reassignConfirmed = txResult.kind === 'reassigned';
    this.logTransition({
      transitionType: TRANSITION_TYPES.manualReassign,
      outcome: reassignConfirmed ? OUTCOMES.confirmed : OUTCOMES.idempotentReplay,
      conversationId,
      correlationId,
      reasonCode: REASON_CODES.manualReassign,
      actorKind: 'operator',
      durationMs: Date.now() - startedAt,
      ...attentionCommitFields(txResult, committed, actor, reassignConfirmed),
    });
    this._notify(committed, txResult.handoff, { correlationId });
    return this._publicResult(committed, txResult.handoff, actor, {
      idempotent: txResult.kind === 'idempotent',
      assignedAgentLabel: targetUsername,
    });
    } catch (error) {
      this._logTakeoverFailure({
        conversationId,
        correlationId,
        actor,
        error,
        startedAt,
        transitionType: TRANSITION_TYPES.manualReassign,
        reasonCode: REASON_CODES.manualReassign,
      });
      throw error;
    }
  }

  async _replayRequest({
    transaction,
    conversationId,
    operation,
    clientRequestId,
    actor,
    requestHash,
    locked,
    stillOwns,
  }) {
    const existing = await this.findOperationRequest(
      conversationId,
      operation,
      clientRequestId,
      { transaction },
    );
    if (!existing) return null;
    const sameActor = agentsMatch(existing.actorAgentId || existing.actor_agent_id, actor.agentId);
    const sameHash = (existing.requestHash || existing.request_hash) === requestHash;
    if (!sameActor || !sameHash) {
      throw appError(
        'IDEMPOTENCY_CONFLICT',
        'Ese identificador de solicitud ya fue usado con otro actor o con otros datos.',
        409,
      );
    }
    if (stillOwns(locked)) {
      const handoff = await this._latestActiveHandoff(conversationId, transaction);
      return {
        kind: 'replay',
        conversation: locked,
        handoff,
        previous: attentionSnapshot(locked),
      };
    }
    throw appError(
      'IDEMPOTENCY_STALE',
      'La solicitud ya se confirmó y la conversación ya no está en ese estado. No se vuelve a aplicar.',
      409,
    );
  }

  async _saveRequest(entry, transaction) {
    try {
      await this.saveOperationRequest(entry, { transaction });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      throw appError(
        'IDEMPOTENCY_CONFLICT',
        'Ese identificador de solicitud ya fue usado.',
        409,
      );
    }
  }

  async _latestActiveHandoff(conversationId, transaction) {
    const active = await this.handoffRepo.findActiveByConversationIdForUpdate(
      conversationId,
      { transaction },
    );
    return active[0] || null;
  }

  async _assignActiveHandoff(locked, actor, now, transaction, { reassign = false } = {}) {
    const active = await this.handoffRepo.findActiveByConversationIdForUpdate(
      locked.id,
      { transaction },
    );
    if (active.length > 0) {
      const ranked = [...active].sort((left, right) => {
        const leftAt = new Date(left.requestedAt || 0).getTime();
        const rightAt = new Date(right.requestedAt || 0).getTime();
        return rightAt - leftAt;
      });
      const [primary, ...extras] = ranked;
      for (const extra of extras) {
        await this.handoffRepo.updateHandoff(extra.id, {
          status: 'resolved',
          resolvedAt: now,
          resolutionNote: 'superseded_by_manual_takeover',
        }, { transaction });
      }
      return this.handoffRepo.updateHandoff(primary.id, {
        status: 'assigned',
        assignedAgentId: actor.agentId,
        assignedAt: now,
      }, { transaction });
    }
    if (reassign) {
      throw appError(
        'HANDOFF_NOT_ACTIVE',
        'No hay una atención humana activa para reasignar.',
        409,
      );
    }
    const created = await this.handoffRepo.createHandoff({
      conversationId: locked.id,
      requestedBy: 'agent',
      reason: 'manual_takeover',
      status: 'assigned',
      assignedAgentId: actor.agentId,
    }, { transaction });
    return this.handoffRepo.updateHandoff(created.id, { assignedAt: now }, { transaction });
  }

  async _resetRuntime(conversation, context = {}) {
    if (!conversation?.externalUserId || typeof this.runtimeSession.resetSession !== 'function') return;
    try {
      await this.runtimeSession.resetSession(conversation.externalUserId);
    } catch (error) {
      logAuxiliaryAttentionEvent('manual_takeover_runtime_reset_failed', {
        conversationId: conversation.id,
        correlationId: context.correlationId,
        errorCode: ERROR_CODES.runtimeResetFailed,
        outcome: OUTCOMES.error,
      });
    }
  }

  _notify(conversation, handoff, context = {}) {
    try {
      this.notifyAssigned(conversation, handoff || null);
    } catch (error) {
      logAuxiliaryAttentionEvent('manual_takeover_notify_failed', {
        conversationId: conversation?.id,
        correlationId: context.correlationId,
        errorCode: ERROR_CODES.unexpectedFailure,
        outcome: OUTCOMES.error,
      });
    }
  }

  _publicResult(conversation, handoff, actor, { idempotent, assignedAgentLabel = null }) {
    const access = describeTakeoverAccess(conversation, {
      role: actor.role,
      agentId: actor.agentId,
      username: actor.username,
    }, { enabled: this.enabled() });
    const label = assignedAgentLabel || actor.username || null;
    return {
      idempotent,
      assignedAgentLabel: label,
      humanHandoff: mapHumanHandoffPublic(handoff),
      conversation: {
        ...mapConversationPublic(conversation),
        ...access,
        assignedAgentLabel: label,
      },
    };
  }
}

function normalizeRequestId(value) {
  if (value == null) return null;
  const trimmed = String(value).trim();
  if (!trimmed || trimmed.length > 80) return null;
  return trimmed;
}

function hashOperation(operation, actor, params) {
  return crypto.createHash('sha256').update(JSON.stringify({
    operation,
    actorId: String(actor?.agentId || ''),
    reason: params.reason || null,
    expectedVersion: params.expectedVersion ?? null,
    targetAgentId: params.targetAgentId || null,
  })).digest('hex');
}

function isUniqueViolation(error) {
  return error?.number === 2627 || error?.number === 2601;
}

async function findOperationRequestSql(conversationId, operation, clientRequestId, options = {}) {
  const { transaction } = options;
  return conversationOperationRequestRepository.find(
    conversationId,
    operation,
    clientRequestId,
    { transaction },
  );
}

async function insertOperationRequestSql(entry, options = {}) {
  const { transaction } = options;
  await conversationOperationRequestRepository.insert(entry, { transaction });
}

async function insertAuditLog(entry, options = {}) {
  const { transaction } = options;
  await auditLogRepository.insert(
    {
      actorUserId: entry.actorUserId || null,
      entityType: entry.entityType,
      entityId: entry.entityId,
      action: entry.action,
      beforeJson: JSON.stringify(entry.beforeJson ?? null),
      afterJson: JSON.stringify(entry.afterJson ?? null),
      metadataJson: JSON.stringify({
        ...(entry.metadata || {}),
        actor: entry.metadata?.actor || 'user',
      }),
    },
    { transaction },
  );
}

const conversationTakeoverService = new ConversationTakeoverService();
export default conversationTakeoverService;
