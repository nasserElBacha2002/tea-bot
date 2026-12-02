import attachmentRepository from '../../repositories/conversation-message-attachment.repository.js';
import twilioMessageDeliveryService from '../twilio-message-delivery.service.js';
import { isUuid } from '../../utils/conversation-search.js';
import { createHttpAppError } from '../../utils/http-app-error.js';

const appError = createHttpAppError;

export function parsePositiveInt(value, { fallback, min = 1, max }) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(Math.trunc(n), min), max);
}

export function wantsTailLoad(query) {
  const tail = String(query.tail ?? query.mode ?? '').toLowerCase();
  return tail === '1' || tail === 'true' || tail === 'tail';
}

export function optionalMessageId(value) {
  if (value == null || value === '') return null;
  const id = String(value).trim();
  if (!isUuid(id)) {
    throw appError('VALIDATION', 'Identificador de mensaje inválido', 400);
  }
  return id;
}

/**
 * @param {Record<string, unknown>} [query]
 */
export function parseConversationMessagesQuery(query = {}) {
  if (query.limit != null && query.limit !== '' && !Number.isInteger(Number(query.limit))) {
    throw appError('VALIDATION', 'limit debe ser un entero entre 1 y 500', 400);
  }
  const limit = Math.min(Math.max(Number(query.limit) || 100, 1), 500);
  if (query.offset != null && query.offset !== '' && !Number.isInteger(Number(query.offset))) {
    throw appError('VALIDATION', 'offset debe ser un entero mayor o igual a 0', 400);
  }
  const offset = Math.max(Number(query.offset) || 0, 0);
  const order = String(query.order || 'asc').toLowerCase() === 'desc' ? 'desc' : 'asc';
  const aroundMessageId = optionalMessageId(query.aroundMessageId);
  const beforeMessageId = optionalMessageId(query.beforeMessageId);
  const afterMessageId = optionalMessageId(query.afterMessageId);
  const tail = wantsTailLoad(query);

  const anchorCount = [aroundMessageId, beforeMessageId, afterMessageId].filter(Boolean).length;
  if (anchorCount > 1) {
    throw appError(
      'VALIDATION',
      'aroundMessageId, beforeMessageId y afterMessageId son mutuamente excluyentes',
      400,
    );
  }
  if (tail && anchorCount > 0) {
    throw appError('VALIDATION', 'tail no combina con anclas de mensaje', 400);
  }
  if (tail && (offset > 0 || order === 'desc')) {
    throw appError('VALIDATION', 'tail requiere offset 0 y order asc', 400);
  }
  if (anchorCount > 0 && offset > 0) {
    throw appError('VALIDATION', 'offset no aplica con anclas de mensaje', 400);
  }

  return {
    limit,
    offset,
    order,
    aroundMessageId,
    beforeMessageId,
    afterMessageId,
    tail,
  };
}

function groupAttachmentsByMessageId(rows) {
  const map = new Map();
  for (const row of rows || []) {
    const list = map.get(row.messageId) || [];
    list.push(row);
    map.set(row.messageId, list);
  }
  return map;
}

/** @param {object[]} messages */
export async function hydrateMessagesPublic(messages) {
  const attachmentMap = groupAttachmentsByMessageId(
    await attachmentRepository.findByMessageIds(messages.map((m) => m.id)),
  );
  const deliveryMap = await twilioMessageDeliveryService.buildDeliveryStatusMapForMessages(messages);
  return twilioMessageDeliveryService.mapMessagesPublicWithDelivery(
    messages,
    attachmentMap,
    deliveryMap,
  );
}