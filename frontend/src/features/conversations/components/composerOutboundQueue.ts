import { createClientRequestId } from '../utils/clientRequestId';
import {
  INBOX_ATTACHMENT_ACCEPT,
  INBOX_MAX_OUTBOUND_FILES,
} from '../utils/inboxAttachmentPayload';
import type { ConversationStatus } from '../types/conversation.types';

export type ComposerFileStatus = 'idle' | 'sending' | 'ok' | 'error';

export interface ComposerFileItem {
  id: string;
  file: File;
  clientRequestId: string;
  status: ComposerFileStatus;
  errorMessage?: string | null;
  /** El caption ya viajó con este archivo en un intento anterior del lote. */
  includedCaption?: boolean;
  /** Indicador efímero para el lote en curso (reintentos sin repetir caption). */
  includeBody?: boolean;
}

export interface ComposerSendPayload {
  body: string;
  files: ComposerFileItem[];
  batchClientRequestId: string;
}

export interface ComposerSendResult {
  results?: Array<{ clientRequestId: string; ok: boolean; error?: { message?: string } }>;
}

export function pausedAttentionNotice(input: {
  status: ConversationStatus;
  takeoverBlock?: string | null;
  assignedAgentLabel?: string | null;
}): string | null {
  const exclusiveAttention = input.takeoverBlock != null && input.takeoverBlock !== 'disabled';
  if (!(exclusiveAttention && (input.status === 'assigned' || input.status === 'paused'))) return null;
  if (input.takeoverBlock === 'shared_inbox') {
    return input.assignedAgentLabel
      ? `Atención humana. La tomó ${input.assignedAgentLabel}. Podés seguir respondiendo.`
      : 'Atención humana. Otro agente la tomó. Podés seguir respondiendo.';
  }
  return input.assignedAgentLabel
    ? `Atención humana. Atiende ${input.assignedAgentLabel}.`
    : 'Atención humana. Estás atendiendo esta conversación.';
}

export function classifyPickedFiles(picked: FileList | null): { next: ComposerFileItem[]; error: string | null } {
  if (!picked?.length) return { next: [], error: null };
  const allowed = INBOX_ATTACHMENT_ACCEPT.split(',');
  const next: ComposerFileItem[] = [];
  let error: string | null = null;
  for (const file of Array.from(picked)) {
    const mime = file.type?.toLowerCase() || '';
    if (!allowed.includes(mime)) {
      error = 'Solo se permiten imágenes JPEG/PNG o PDF.';
      continue;
    }
    next.push({
      id: `${file.name}-${file.size}-${file.lastModified}`,
      file,
      clientRequestId: createClientRequestId(),
      status: 'idle',
    });
  }
  return { next, error };
}

export function mergeComposerFiles(
  prev: ComposerFileItem[],
  next: ComposerFileItem[],
): { files: ComposerFileItem[]; error: string | null } {
  const merged = [...prev];
  let error: string | null = null;
  for (const item of next) {
    if (merged.length >= INBOX_MAX_OUTBOUND_FILES) {
      error = `Máximo ${INBOX_MAX_OUTBOUND_FILES} archivos por envío.`;
      break;
    }
    if (!merged.some((row) => row.id === item.id)) merged.push(item);
  }
  return { files: merged, error };
}

export function pickSendItems(files: ComposerFileItem[], retryFailedOnly: boolean) {
  if (retryFailedOnly) return files.filter((item) => item.status === 'error');
  return files.filter((item) => item.status === 'idle' || item.status === 'error');
}

export function queueWithCaption(files: ComposerFileItem[], queue: ComposerFileItem[], body: string) {
  const captionAlreadySent = files.some((item) => item.includedCaption);
  let captionPending = Boolean(body) && !captionAlreadySent;
  return queue.map((item) => {
    const includeBody = captionPending;
    if (includeBody) captionPending = false;
    return { ...item, includeBody };
  });
}

export function markFilesSending(files: ComposerFileItem[], queue: ComposerFileItem[]) {
  return files.map((item) => (
    queue.some((queued) => queued.id === item.id)
      ? { ...item, status: 'sending' as const, errorMessage: null }
      : item
  ));
}

export function applyComposerSendResult(
  files: ComposerFileItem[],
  queueWithBodies: ComposerFileItem[],
  response: ComposerSendResult | void,
): { files: ComposerFileItem[]; clearText: boolean } {
  if (!response?.results?.length) {
    return { files: [], clearText: true };
  }
  const byClient = new Map(response.results.map((row) => [row.clientRequestId, row]));
  const next = files.map((item) => {
    const row = byClient.get(item.clientRequestId);
    if (!row) return item;
    const status: ComposerFileStatus = row.ok ? 'ok' : 'error';
    const sentItem = queueWithBodies.find((queued) => queued.clientRequestId === item.clientRequestId);
    return {
      ...item,
      status,
      includedCaption: item.includedCaption || Boolean(row.ok && sentItem?.includeBody),
      errorMessage: row.ok ? null : row.error?.message || 'No se pudo enviar',
    };
  }).filter((item) => item.status !== 'ok');
  return { files: next, clearText: response.results.every((row) => row.ok) };
}
