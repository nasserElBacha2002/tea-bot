import { createHash } from 'node:crypto';
import conversationOperationRequestRepository from '../../repositories/conversation-operation-request.repository.js';
import conversationMessageRepository from '../../repositories/conversation-message.repository.js';
import { mapConversationPublic, mapMessagePublic } from '../../utils/conversation-inbox.mapper.js';
import { createHttpAppError } from '../../utils/http-app-error.js';
import { OUTBOUND_DELIVERY_STATES } from './constants.js';

export const AGENT_SEND_OPERATION = 'agent_send_message';

const DEFAULT_MAX_BATCH = 5;
const DEFAULT_DISPATCH_LEASE_MS = 2 * 60 * 1000;

export function dispatchLeaseMs() {
  const parsed = Number(process.env.OUTBOUND_DISPATCH_LEASE_MS);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_DISPATCH_LEASE_MS;
  return Math.min(Math.floor(parsed), 10 * 60 * 1000);
}

export const appError = createHttpAppError;

export function isUniqueViolation(error) {
  return error?.number === 2627 || error?.number === 2601;
}

export function normalizeClientRequestId(raw) {
  const value = String(raw || '').trim();
  if (!value || value.length > 80) return null;
  return value;
}

export function maxOutboundBatchSize() {
  const parsed = Number(process.env.INBOX_OUTBOUND_MAX_ATTACHMENTS);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_MAX_BATCH;
  return Math.min(Math.floor(parsed), DEFAULT_MAX_BATCH);
}

export function hashAgentSendPayload({ body = '', attachmentSha256 = '' } = {}) {
  const seed = `${String(body || '').trim()}\n${String(attachmentSha256 || '')}`;
  return createHash('sha256').update(seed).digest('hex');
}

/**
 * @param {string} conversationId
 * @param {string} clientRequestId
 * @param {import('../../types/persistence-options.js').TransactionOptions} [options]
 */
export async function findAgentSendOperation(conversationId, clientRequestId, options = {}) {
  return conversationOperationRequestRepository.find(
    conversationId,
    AGENT_SEND_OPERATION,
    clientRequestId,
    options,
  );
}

/** @param {object} entry @param {import('../../types/persistence-options.js').TransactionOptions} [options] */
export async function insertAgentSendOperation(entry, options = {}) {
  await conversationOperationRequestRepository.insert(
    {
      conversationId: entry.conversationId,
      operation: AGENT_SEND_OPERATION,
      clientRequestId: entry.clientRequestId,
      actorAgentId: entry.actorAgentId,
      requestHash: entry.requestHash,
    },
    options,
  );
}

export function outboundDeliveryMeta(base, patch) {
  return {
    ...(base || {}),
    outboundDelivery: {
      ...(base?.outboundDelivery || {}),
      ...patch,
    },
  };
}

export async function expireStaleOutboundDispatchLeases(messageId) {
  await conversationMessageRepository.expireStaleOutboundDispatchLeases(messageId);
}

/**
 * Arrienda exclusivamente el despacho Twilio de un mensaje pending/failed (sin transacción abierta).
 */
export async function tryAcquireOutboundDispatchLease(messageId, workerId) {
  await expireStaleOutboundDispatchLeases(messageId);
  const leaseUntil = new Date(Date.now() + dispatchLeaseMs()).toISOString();
  return conversationMessageRepository.tryAcquireOutboundDispatchLease(
    messageId,
    workerId,
    leaseUntil,
  );
}

/**
 * @param {string} conversationId
 * @param {string} clientRequestId
 * @param {import('../../types/persistence-options.js').TransactionOptions} [options]
 */
export async function loadMessageForClientRequest(conversationId, clientRequestId, options = {}) {
  return conversationMessageRepository.findByClientRequestId(
    conversationId,
    clientRequestId,
    options,
  );
}

export function mapPublicResult(conversation, message, attachments = []) {
  return {
    ok: true,
    message: mapMessagePublic(message, { attachments }),
    conversation: mapConversationPublic(conversation),
    idempotent: false,
  };
}

export function twilioOutcomeFromError(error) {
  if (error?.code === 'TWILIO_SEND_FAILED') {
    return { state: OUTBOUND_DELIVERY_STATES.FAILED, retryable: true };
  }
  if (error?.code === 'ECONNABORTED' || error?.code === 'ETIMEDOUT' || error?.code === 'ENOTFOUND') {
    return { state: OUTBOUND_DELIVERY_STATES.UNCERTAIN, retryable: false };
  }
  return {
    state: OUTBOUND_DELIVERY_STATES.FAILED,
    retryable: Boolean(error?.code === 'TWILIO_SEND_FAILED'),
  };
}