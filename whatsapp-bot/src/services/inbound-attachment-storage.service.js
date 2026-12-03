import { config } from '../config.js';
import attachmentRepository from '../repositories/conversation-message-attachment.repository.js';
import { createHttpAppError } from '../utils/http-app-error.js';
import { storeAcquiredAttachment } from './inbound-attachment-commit.service.js';
import {
  isAllowedInboundMime,
  normalizeInboundMimeType,
  sanitizeAttachmentDisplayName,
  sniffInboundMediaContent,
} from '../utils/inbound-media-policy.js';
import {
  deleteInboundMediaObject,
  resolveInboundMediaRoot,
} from '../utils/inbound-media-storage.js';

/**
 * Simulador / carga directa: sin Twilio, persiste en almacenamiento privado DIN-439.
 */
export async function storeSimulatorUpload({
  conversation,
  message,
  buffer,
  mimeType,
  originalName,
  ordinal = 0,
}) {
  if (!conversation?.id || !message?.id || !Buffer.isBuffer(buffer)) {
    throw Object.assign(new Error('upload_invalid'), { code: 'VALIDATION' });
  }
  const allowed = config.inboundMediaAllowedMimeTypes;
  const maxBytes = config.inboundMediaMaxBytes;
  if (buffer.length === 0) throw Object.assign(new Error('content_empty'), { code: 'VALIDATION' });
  if (buffer.length > maxBytes) throw Object.assign(new Error('size_limit_exceeded'), { code: 'VALIDATION' });

  const headerMime = normalizeInboundMimeType(mimeType);
  const sniffed = sniffInboundMediaContent(buffer);
  const effectiveMime = sniffed || headerMime;
  if (!effectiveMime || !isAllowedInboundMime(effectiveMime, allowed)) {
    throw Object.assign(new Error('mime_not_allowed'), { code: 'VALIDATION' });
  }
  if (sniffed && headerMime && sniffed !== headerMime) {
    throw Object.assign(new Error('content_invalid'), { code: 'VALIDATION' });
  }

  const row = await attachmentRepository.upsertPending({
    messageId: message.id,
    conversationId: conversation.id,
    ordinal,
    providerMediaIndex: ordinal,
    mimeType: effectiveMime,
    originalName: sanitizeAttachmentDisplayName(originalName),
    sourceUrl: null,
  });
  if (row.status === 'stored') return row;
  if (row.status !== 'pending' && row.status !== 'failed') {
    throw createHttpAppError('ATTACHMENT_IN_PROGRESS', 'El adjunto todavía se está guardando', 503);
  }
  const acquired = await attachmentRepository.tryAcquireForDownload(row.id, {
    expectedStatus: row.status,
    expectedRetryCount: row.retryCount ?? 0,
  });
  if (!acquired) {
    const current = await attachmentRepository.findById(row.id);
    if (current?.status === 'stored') return current;
    throw createHttpAppError('ATTACHMENT_IN_PROGRESS', 'El adjunto todavía se está guardando', 503);
  }

  return storeAcquiredAttachment(acquired, { buffer, byteSize: buffer.length, mimeType: effectiveMime });
}

export async function deleteStoredObjects(storageKeys) {
  const root = resolveInboundMediaRoot();
  let deleted = 0;
  let failed = 0;
  for (const key of storageKeys || []) {
    try {
      await deleteInboundMediaObject(root, key);
      deleted += 1;
    } catch {
      failed += 1;
    }
  }
  return { deleted, failed };
}
