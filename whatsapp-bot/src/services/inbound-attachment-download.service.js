import { config } from '../config.js';
import attachmentRepository from '../repositories/conversation-message-attachment.repository.js';
import { AttachmentCommitError, storeAcquiredAttachment } from './inbound-attachment-commit.service.js';
import {
  classifyInboundDownloadFailure,
  computeInboundMediaRetryDelayMs,
  isAllowedInboundMime,
  isPermanentInboundMediaFailure,
  normalizeInboundMimeType,
  sniffInboundMediaContent,
} from '../utils/inbound-media-policy.js';
import {
  resolveInboundMediaRoot,
  verifyInboundMediaObject,
} from '../utils/inbound-media-storage.js';
import { assertTwilioMediaUrl, fetchTwilioMediaWithRedirects } from '../utils/twilio-media-url.js';

function buildBasicAuthHeader() {
  const sid = String(config.twilioAccountSid || '').trim();
  const token = String(config.twilioAuthToken || '').trim();
  if (!sid || !token) return null;
  return `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`;
}

function isInboundMediaEnabled() {
  return Boolean(config.inboundMediaEnabled);
}

function allowedMimes() {
  return config.inboundMediaAllowedMimeTypes;
}

export async function processAttachmentRow(row) {
  if (!row?.id || !isInboundMediaEnabled()) return row;
  if (row.status === 'stored' && row.storageKey) {
    const root = resolveInboundMediaRoot();
    const ok = await verifyInboundMediaObject(root, row.storageKey).catch(() => false);
    if (ok) return row;
    row = await attachmentRepository.markFailed(row.id, 'store_fs_verify_failed', {
      expectedStatus: 'stored', expectedRetryCount: row.retryCount, expectedStorageKey: row.storageKey,
    });
  }
  if (!row || row.status === 'stored' || row.status === 'downloading') return row;
  if (isPermanentInboundMediaFailure(row.failureReason)) return row;

  const acquired = await attachmentRepository.tryAcquireForDownload(row.id, {
    expectedStatus: row.status,
    expectedRetryCount: row.retryCount ?? 0,
  });
  if (!acquired) return row;

  return downloadAndStore(acquired);
}

async function downloadAndStore(row) {
  const allowed = allowedMimes();
  const mimeDeclared = normalizeInboundMimeType(row.mimeType);
  if (mimeDeclared && !isAllowedInboundMime(mimeDeclared, allowed)) {
    return failWithRetry(row, 'mime_not_allowed');
  }

  const authHeader = buildBasicAuthHeader();
  if (!authHeader) {
    return failWithRetry(row, 'twilio_not_configured', { retry: false });
  }

  let sourceUrl;
  try {
    sourceUrl = assertTwilioMediaUrl(row.sourceUrl);
  } catch {
    return failWithRetry(row, 'url_not_allowed');
  }

  let buffer;
  let byteSize;
  let headerMime;
  try {
    const downloaded = await fetchTwilioMediaWithRedirects(sourceUrl, {
      authHeader,
      timeoutMs: config.inboundMediaDownloadTimeoutMs,
      maxBytes: config.inboundMediaMaxBytes,
    });
    buffer = downloaded.buffer;
    byteSize = downloaded.byteSize;
    headerMime = normalizeInboundMimeType(downloaded.resolvedMime);
  } catch (error) {
    const reason = classifyInboundDownloadFailure(error);
    return failWithRetry(row, reason);
  }

  const sniffed = sniffInboundMediaContent(buffer);
  if (!sniffed) {
    return failWithRetry(row, 'content_invalid');
  }
  const effectiveMime = sniffed;
  if (mimeDeclared && mimeDeclared !== effectiveMime) {
    return failWithRetry(row, 'content_invalid');
  }
  if (headerMime && headerMime !== effectiveMime) {
    return failWithRetry(row, 'content_invalid');
  }
  if (!isAllowedInboundMime(effectiveMime, allowed)) {
    return failWithRetry(row, 'mime_not_allowed');
  }

  try {
    return await storeAcquiredAttachment(row, {
      buffer, byteSize, mimeType: effectiveMime, retryAt: attachmentRetryAt(row),
    });
  } catch (error) {
    if (error instanceof AttachmentCommitError) return error.attachment;
    throw error;
  }
}

function attachmentRetryAt(row) {
  const retryCount = Number(row.retryCount ?? 0) + 1;
  if (retryCount >= config.inboundMediaMaxRetries) return null;
  const delayMs = computeInboundMediaRetryDelayMs(retryCount, config.inboundMediaRetryBaseMs);
  return new Date(Date.now() + delayMs);
}

async function failWithRetry(row, reason, { retry = true } = {}) {
  const retryAt = retry && !isPermanentInboundMediaFailure(reason) ? attachmentRetryAt(row) : null;
  return attachmentRepository.markFailed(row.id, reason, {
    expectedStatus: 'downloading', expectedRetryCount: row.retryCount, retryAt,
  });
}
