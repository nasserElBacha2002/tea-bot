import conversationMessageRepository from '../../repositories/conversation-message.repository.js';
import conversationSearchRepository from '../../repositories/conversation-search.repository.js';
import { createHttpAppError } from '../../utils/http-app-error.js';
import {
  hydrateMessagesPublic,
  parsePositiveInt,
} from './messages-query.js';

const appError = createHttpAppError;

async function aroundPage(conversationId, aroundMessageId, query) {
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

async function beforePage(conversationId, beforeMessageId, query) {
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

async function afterPage(conversationId, afterMessageId, query) {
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

async function tailPage(conversationId, limit) {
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

export async function listConversationMessagePages(conversationId, parsed, query) {
  if (parsed.aroundMessageId) {
    return aroundPage(conversationId, parsed.aroundMessageId, query);
  }
  if (parsed.beforeMessageId) {
    return beforePage(conversationId, parsed.beforeMessageId, query);
  }
  if (parsed.afterMessageId) {
    return afterPage(conversationId, parsed.afterMessageId, query);
  }
  if (parsed.tail) {
    return tailPage(conversationId, parsed.limit);
  }
  const [messages, total] = await Promise.all([
    conversationMessageRepository.listByConversationId(conversationId, {
      limit: parsed.limit,
      offset: parsed.offset,
      order: parsed.order,
    }),
    conversationMessageRepository.countByConversationId(conversationId),
  ]);
  return {
    items: await hydrateMessagesPublic(messages),
    total,
    limit: parsed.limit,
    offset: parsed.offset,
    order: parsed.order,
  };
}
