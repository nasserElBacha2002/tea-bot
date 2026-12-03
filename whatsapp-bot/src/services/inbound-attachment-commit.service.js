import { createHash, randomUUID } from 'node:crypto';
import { config } from '../config.js';
import attachmentRepository from '../repositories/conversation-message-attachment.repository.js';
import { extensionForInboundMime } from '../utils/inbound-media-policy.js';
import { resolveInboundMediaRoot, writeInboundMediaObject } from '../utils/inbound-media-storage.js';
import {
  beginAttachmentWrite,
  finishAttachmentWrite,
  forEachExpiredAttachmentWrite,
} from './inbound-attachment-journal.js';

export class AttachmentCommitError extends Error {
  constructor(reason, { cause, attachment = null }) {
    super(reason, { cause });
    this.attachment = attachment;
  }
}

function ownsAttempt(attachment, attempt) {
  return attachment?.status === 'downloading' && attachment.retryCount === attempt.retryCount;
}

function referencesObject(attachment, storageKey) {
  return attachment?.storageKey === storageKey;
}

async function settleWrittenObject(root, storageKey, attachment) {
  try {
    await finishAttachmentWrite(root, storageKey, { discard: !referencesObject(attachment, storageKey) });
  } catch (error) {
    // Keep the intent for the next pass if cleanup could not be completed.
    console.warn('[inbound-media] attachment cleanup deferred:', error.message);
  }
}

export async function storeAcquiredAttachment(row, { buffer, byteSize, mimeType, retryAt = null }) {
  const root = resolveInboundMediaRoot();
  const storageKey = `${randomUUID().replace(/-/g, '')}${extensionForInboundMime(mimeType)}`;
  const expectedRetryCount = row.retryCount;
  let reason = 'store_fs_write_failed';
  let attachment;
  let cause;
  try {
    const stagingPath = await beginAttachmentWrite(root, storageKey, row);
    await writeInboundMediaObject(root, storageKey, buffer, { stagingPath });
    reason = 'store_commit_failed';
    attachment = await attachmentRepository.markStored(row.id, {
      storageKey, byteSize, mimeType, sha256: createHash('sha256').update(buffer).digest('hex'),
    }, { expectedRetryCount });
    if (!referencesObject(attachment, storageKey) || attachment.status !== 'stored') {
      throw new Error('attachment_commit_not_owned');
    }
  } catch (error) {
    cause = error;
    try {
      // This fenced write serializes with markStored, including a commit whose
      // response was lost. A winning stored row is left intact.
      attachment = await attachmentRepository.markFailed(row.id, reason, {
        expectedStatus: 'downloading', expectedRetryCount, retryAt,
      });
    } catch (reconciliationError) {
      console.warn('[inbound-media] attachment commit awaiting recovery:', reconciliationError.message);
      throw new AttachmentCommitError(reason, { cause });
    }
    await settleWrittenObject(root, storageKey, attachment);
    if (attachment?.status === 'stored' && referencesObject(attachment, storageKey)) return attachment;
    const failed = attachment?.status === 'failed' && attachment.retryCount === expectedRetryCount;
    throw new AttachmentCommitError(reason, { cause, attachment: failed ? attachment : null });
  }

  await settleWrittenObject(root, storageKey, attachment);
  return attachment;
}

export async function recoverAttachmentCommits() {
  const root = resolveInboundMediaRoot();
  const cutoff = Date.now() - config.inboundMediaStuckDownloadingSeconds * 1000;
  await forEachExpiredAttachmentWrite(root, cutoff, async (storageKey, attempt) => {
    let attachment = await attachmentRepository.findById(attempt.id);
    if (ownsAttempt(attachment, attempt)) {
      // Revoke only this stalled attempt before discarding its object.
      if (!(new Date(attachment.updatedAt).getTime() <= cutoff)) return;
      attachment = await attachmentRepository.markFailed(attempt.id, 'store_commit_interrupted', {
        expectedStatus: 'downloading',
        expectedRetryCount: attempt.retryCount,
      });
      if (ownsAttempt(attachment, attempt)) return;
    }
    await settleWrittenObject(root, storageKey, attachment);
  });
}
