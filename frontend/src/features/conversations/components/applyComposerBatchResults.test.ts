import { describe, expect, it } from 'vitest';
import { applyComposerBatchResults } from './applyComposerBatchResults';
import type { ComposerFileItem } from './ConversationComposer';

function file(clientRequestId: string, status: ComposerFileItem['status'] = 'sending'): ComposerFileItem {
  return {
    id: clientRequestId,
    file: {} as File,
    clientRequestId,
    status,
  };
}

describe('applyComposerBatchResults', () => {
  it('marca ok y error según el resultado del lote', () => {
    const next = applyComposerBatchResults(
      [file('a'), file('b'), file('c', 'idle')],
      [
        { clientRequestId: 'a', ok: true },
        { clientRequestId: 'b', ok: false, error: { message: 'rechazado' } },
      ],
    );
    expect(next[0]?.status).toBe('ok');
    expect(next[0]?.errorMessage).toBeNull();
    expect(next[1]?.status).toBe('error');
    expect(next[1]?.errorMessage).toBe('rechazado');
    expect(next[2]?.status).toBe('idle');
  });

  it('usa un mensaje genérico si el error no trae texto', () => {
    const next = applyComposerBatchResults(
      [file('a')],
      [{ clientRequestId: 'a', ok: false }],
    );
    expect(next[0]?.errorMessage).toBe('No se pudo enviar');
  });
});
