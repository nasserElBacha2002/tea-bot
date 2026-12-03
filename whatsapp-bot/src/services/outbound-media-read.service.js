import { createReadStream, promises as fs } from 'node:fs';
import {
  absoluteStoragePath,
  resolveInboundMediaRoot,
  verifyInboundMediaObject,
} from '../utils/inbound-media-storage.js';
import { outboundMediaUrlFilename, verifyOutboundMediaGrant } from '../utils/outbound-media-grant.js';
import { normalizeInboundMimeType } from '../utils/inbound-media-policy.js';
import { createHttpAppError } from '../utils/http-app-error.js';

function dispositionForOutboundMime(mimeType) {
  const normalized = normalizeInboundMimeType(mimeType);
  if (normalized === 'image/jpeg' || normalized === 'image/png') return 'inline';
  return 'attachment';
}

export async function openGrantedFile(token) {
  const grant = verifyOutboundMediaGrant(token);
  const rootDir = resolveInboundMediaRoot();
  const readable = await verifyInboundMediaObject(rootDir, grant.storageKey).catch(() => false);
  if (!readable) {
    throw createHttpAppError('NOT_FOUND', 'NOT_FOUND', 404);
  }
  const absolutePath = absoluteStoragePath(rootDir, grant.storageKey);
  const stat = await fs.stat(absolutePath);
  return {
    mimeType: grant.mimeType,
    filename: outboundMediaUrlFilename(grant.originalName, grant.mimeType),
    disposition: dispositionForOutboundMime(grant.mimeType),
    byteSize: stat.size,
    openStream: () => createReadStream(absolutePath),
  };
}
