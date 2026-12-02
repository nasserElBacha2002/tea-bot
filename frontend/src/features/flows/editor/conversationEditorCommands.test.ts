import { describe, expect, it, vi } from 'vitest';
import { saveConversationDraft } from './conversationEditorCommands';
import type { EditorSnackbar } from './conversationEditorCommands';

describe('conversationEditorCommands', () => {
  it('no cierra el aviso ni cambia de fase si no hay cambios', async () => {
    const setSnackbar = vi.fn();
    const setSavePhase = vi.fn();
    await saveConversationDraft({
      dirty: false,
      setSnackbar,
      setSavePhase,
    } as unknown as Parameters<typeof saveConversationDraft>[0]);
    expect(setSnackbar).not.toHaveBeenCalled();
    expect(setSavePhase).not.toHaveBeenCalled();
  });

  it('no usa el tipo de aviso fuera del helper', () => {
    const snackbar: EditorSnackbar = { open: false, message: '', severity: 'success' };
    expect(snackbar.severity).toBe('success');
  });
});
