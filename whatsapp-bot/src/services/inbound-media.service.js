import { config } from '../config.js';
import attachmentRepository from '../repositories/conversation-message-attachment.repository.js';
import { normalizeInboundMimeType, sanitizeAttachmentDisplayName } from '../utils/inbound-media-policy.js';
import { assertTwilioMediaUrl, fetchTwilioMediaWithRedirects } from '../utils/twilio-media-url.js';
import { processAttachmentRow } from './inbound-attachment-download.service.js';
import { deleteStoredObjects, storeSimulatorUpload } from './inbound-attachment-storage.service.js';

/** @deprecated usar fetchTwilioMediaWithRedirects en tests nuevos */
export async function downloadTwilioMedia(url, options) {
  return fetchTwilioMediaWithRedirects(url, options);
}

function isEnabled() {
  return Boolean(config.inboundMediaEnabled);
}

/**
 * Webhook: solo filas pending (rápido). La descarga corre en el worker.
 */
async function ensureInboundAttachmentRows({ conversation, message, event }) {
  const media = Array.isArray(event?.media) ? event.media : [];
  if (!isEnabled() || !media.length || !message?.id || !conversation?.id) return [];

  const rows = [];
  for (let ordinal = 0; ordinal < media.length; ordinal += 1) {
    const item = media[ordinal];
    let sourceUrl = null;
    try {
      sourceUrl = assertTwilioMediaUrl(item.url);
    } catch {
      sourceUrl = null;
    }
    const row = await attachmentRepository.upsertPending({
      messageId: message.id,
      conversationId: conversation.id,
      ordinal,
      providerMediaIndex: item.index ?? ordinal,
      mimeType: normalizeInboundMimeType(item.contentType) || null,
      originalName: sanitizeAttachmentDisplayName(item.fileName),
      sourceUrl,
    });
    if (!sourceUrl && row?.status === 'pending') {
      const failed = await attachmentRepository.markFailed(row.id, 'url_not_allowed');
      rows.push(failed);
      continue;
    }
    rows.push(row);
  }
  return rows;
}

export default {
  isEnabled,
  allowedMimes: () => config.inboundMediaAllowedMimeTypes,
  ensureInboundAttachmentRows,
  persistForInboundMessage: ensureInboundAttachmentRows,
  processAttachmentRow,
  storeSimulatorUpload,
  deleteStoredObjects,
};
