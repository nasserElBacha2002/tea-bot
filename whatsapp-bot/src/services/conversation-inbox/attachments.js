import { createReadStream } from 'node:fs';
import conversationRepository from '../../repositories/conversation.repository.js';
import attachmentRepository from '../../repositories/conversation-message-attachment.repository.js';
import {
  absoluteStoragePath,
  resolveInboundMediaRoot,
  verifyInboundMediaObject,
} from '../../utils/inbound-media-storage.js';
import { normalizeInboundMimeType } from '../../utils/inbound-media-policy.js';
import {
  attachmentDownloadFilename,
  buildContentDispositionHeader,
} from '../../utils/http-content-disposition.js';
import { createHttpAppError } from '../../utils/http-app-error.js';

const appError = createHttpAppError;

/**
 * @param {string} conversationId
 * @param {string} messageId
 * @param {string} attachmentId
 * @param {{ download?: boolean }} [options]
 */
export async function resolveInboxAttachmentFile(
  conversationId,
  messageId,
  attachmentId,
  { download = false } = {},
) {
  const conversation = await conversationRepository.getConversationById(conversationId);
  if (!conversation) {
    throw appError('NOT_FOUND', 'Conversación no encontrada', 404);
  }

  const attachment = await attachmentRepository.findById(attachmentId);
  if (
    !attachment
    || attachment.conversationId !== conversationId
    || attachment.messageId !== messageId
  ) {
    throw appError('NOT_FOUND', 'Adjunto no encontrado', 404);
  }

  if (attachment.status !== 'stored' || !attachment.storageKey) {
    throw appError('ATTACHMENT_NOT_AVAILABLE', 'El adjunto no está disponible', 404);
  }

  const rootDir = resolveInboundMediaRoot();
  let readable = false;
  try {
    readable = await verifyInboundMediaObject(rootDir, attachment.storageKey);
  } catch {
    readable = false;
  }
  if (!readable) {
    throw appError('NOT_FOUND', 'Archivo no encontrado', 404);
  }

  const mimeType = normalizeInboundMimeType(attachment.mimeType) || 'application/octet-stream';
  const isImage = mimeType === 'image/jpeg' || mimeType === 'image/png';
  const disposition = download || !isImage ? 'attachment' : 'inline';

  return {
    absolutePath: absoluteStoragePath(rootDir, attachment.storageKey),
    mimeType,
    disposition,
    filename: attachmentDownloadFilename(attachment),
    byteSize: attachment.byteSize,
  };
}

/**
 * @param {import('http').ServerResponse} res
 */
export function streamInboxAttachmentToResponse(file, res) {
  if (res.destroyed || res.writableEnded) {
    throw createHttpAppError('CLIENT_CLOSED', 'Cliente desconectado', 499);
  }

  let completed = false;
  let fileStream = null;

  const cleanup = () => {
    if (fileStream && !fileStream.destroyed) fileStream.destroy();
  };

  return new Promise((resolve, reject) => {
    const fail = (error) => {
      if (completed) return;
      completed = true;
      cleanup();
      if (!res.headersSent) reject(error);
      else {
        res.destroy();
        resolve();
      }
    };

    res.on('close', () => {
      if (!completed) cleanup();
    });

    try {
      res.setHeader('Content-Type', file.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader(
        'Content-Disposition',
        buildContentDispositionHeader(file.disposition, file.filename),
      );
      if (file.byteSize != null && file.byteSize >= 0) {
        res.setHeader('Content-Length', String(file.byteSize));
      }
    } catch (error) {
      fail(error);
      return;
    }

    fileStream = createReadStream(file.absolutePath);
    fileStream.on('error', () => {
      fail(appError('NOT_FOUND', 'Archivo no encontrado', 404));
    });
    fileStream.on('end', () => {
      completed = true;
      resolve();
    });
    fileStream.pipe(res);
  });
}