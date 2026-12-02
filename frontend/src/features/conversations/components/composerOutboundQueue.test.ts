import { describe, expect, it } from 'vitest';
import type { ComposerFileItem } from './composerOutboundQueue';
import { INBOX_MAX_OUTBOUND_FILES } from '../utils/inboxAttachmentPayload';
import { applyComposerSendResult, markFilesSending, mergeComposerFiles } from './composerOutboundQueue';

function item(id: string, status: ComposerFileItem['status'] = 'idle'): ComposerFileItem {
  return {
    id,
    file: new File(['a'], `${id}.txt`, { type: 'text/plain' }),
    clientRequestId: id,
    status,
  };
}

describe('composerOutboundQueue', () => {
  it('marca solo la cola como enviando y conserva el resto', () => {
    const queued = item('a');
    const other = item('b');
    const next = markFilesSending([queued, other], [queued]);
    expect(next.find((row) => row.id === 'a')?.status).toBe('sending');
    expect(next.find((row) => row.id === 'b')?.status).toBe('idle');
  });

  it('aplica el resultado sobre el estado previo y no borra archivos ajenos a la respuesta', () => {
    const sending = { ...item('a'), status: 'sending' as const };
    const other = { ...item('b'), status: 'sending' as const };
    const result = applyComposerSendResult(
      [sending, other],
      [{ ...sending, includeBody: true }],
      { results: [{ clientRequestId: 'a', ok: false, error: { message: 'falló' } }] },
    );
    expect(result.clearText).toBe(false);
    expect(result.files.find((row) => row.id === 'a')?.status).toBe('error');
    expect(result.files.find((row) => row.id === 'b')?.status).toBe('sending');
  });

  it('no agrega un archivo por encima del máximo y explica el corte', () => {
    const prev = Array.from({ length: INBOX_MAX_OUTBOUND_FILES }, (_, index) => item(`f${index}`));
    const extra = item('extra');
    const merged = mergeComposerFiles(prev, [extra]);
    expect(merged.files.map((row) => row.id)).toEqual(prev.map((row) => row.id));
    expect(merged.error).toBe(`Máximo ${INBOX_MAX_OUTBOUND_FILES} archivos por envío.`);
  });
});
