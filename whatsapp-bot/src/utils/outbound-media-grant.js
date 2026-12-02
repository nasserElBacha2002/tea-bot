import crypto from 'node:crypto';
import { config, planTwilioPublicUrl } from '../config.js';
import { createHttpAppError } from './http-app-error.js';
import { extensionForInboundMime, sanitizeAttachmentDisplayName } from './inbound-media-policy.js';

const DEFAULT_TTL_MS = 15 * 60 * 1000;

function grantSecret() {
  const secret = String(config.sessionSecret || config.twilioAuthToken || '').trim();
  if (!secret) {
    throw createHttpAppError('OUTBOUND_MEDIA_URL_SECRET_MISSING', 'OUTBOUND_MEDIA_URL_SECRET_MISSING', 500);
  }
  return secret;
}

/**
 * @param {{ storageKey: string, mimeType: string, originalName?: string | null, expiresAtMs?: number }} input
 */
export function createOutboundMediaGrant(input) {
  const storageKey = String(input.storageKey || '').replace(/[/\\]/g, '');
  const mimeType = String(input.mimeType || '').trim().toLowerCase();
  if (!storageKey || !mimeType) throw new Error('grant_invalid');
  const expiresAtMs = Number.isFinite(input.expiresAtMs)
    ? Number(input.expiresAtMs)
    : Date.now() + DEFAULT_TTL_MS;
  const originalName = sanitizeAttachmentDisplayName(input.originalName);
  const body = { sk: storageKey, mt: mimeType, exp: expiresAtMs };
  if (originalName) body.fn = originalName;
  const payload = JSON.stringify(body);
  const payloadB64 = Buffer.from(payload, 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', grantSecret()).update(payloadB64).digest('base64url');
  return { token: `${payloadB64}.${sig}`, expiresAtMs };
}

/**
 * @param {string} token
 * @returns {{ storageKey: string, mimeType: string, expiresAtMs: number, originalName: string | null }}
 */
export function verifyOutboundMediaGrant(token) {
  const value = String(token || '').trim();
  if (!value) throw new Error('grant_invalid');
  const dot = value.lastIndexOf('.');
  if (dot <= 0) throw new Error('grant_invalid');
  const payloadB64 = value.slice(0, dot);
  const sig = value.slice(dot + 1);
  const expected = crypto.createHmac('sha256', grantSecret()).update(payloadB64).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new Error('grant_invalid');
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    throw new Error('grant_invalid');
  }
  const storageKey = String(parsed?.sk || '').replace(/[/\\]/g, '');
  const mimeType = String(parsed?.mt || '').trim().toLowerCase();
  const expiresAtMs = Number(parsed?.exp);
  if (!storageKey || !mimeType || !Number.isFinite(expiresAtMs)) throw new Error('grant_invalid');
  if (Date.now() > expiresAtMs) throw new Error('grant_expired');
  const originalName = sanitizeAttachmentDisplayName(parsed?.fn) || null;
  return { storageKey, mimeType, expiresAtMs, originalName };
}

export function outboundMediaUrlFilename(originalName, mimeType) {
  const safe = sanitizeAttachmentDisplayName(originalName);
  if (safe) return safe;
  const ext = extensionForInboundMime(mimeType) || '.bin';
  return `adjunto${ext}`;
}

/**
 * WhatsApp muestra el último segmento de la URL como nombre; incluir el archivo antes del token.
 * @param {string} token
 * @param {{ originalName?: string | null, mimeType?: string | null }} [meta]
 */
export function buildTwilioFetchableOutboundMediaUrl(token, meta = {}) {
  const plan = planTwilioPublicUrl();
  if (!plan.ok || !plan.origin) {
    throw createHttpAppError('PUBLIC_URL_UNCONFIGURED', 'PUBLIC_URL_UNCONFIGURED', 503);
  }
  const prefix = plan.publicPrefix || '';
  const encodedToken = encodeURIComponent(token);
  const filename = outboundMediaUrlFilename(meta.originalName, meta.mimeType);
  const encodedName = encodeURIComponent(filename);
  return `${plan.origin}${prefix}/media/outbound/${encodedName}/${encodedToken}`;
}