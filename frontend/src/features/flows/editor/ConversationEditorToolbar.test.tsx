// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { ConversationEditorToolbar } from './ConversationEditorToolbar';

const model = {
  flowName: 'Bienvenida',
  status: 'draft',
  statusMain: 'Borrador',
  dirty: true,
  savePhase: 'idle' as const,
  updatePending: false,
  validatePending: false,
  isLoading: false,
  isMdUp: true,
  simulatorEnabled: false,
  downloadingJson: false,
  moreToolsOpen: false,
  canPublish: true,
  isPublishing: false,
  publishReady: true,
};

describe('ConversationEditorToolbar', () => {
  it('guarda cuando hay cambios sin guardar', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(
      <ThemeProvider theme={createTheme()}>
        <ConversationEditorToolbar
          model={model}
          actions={{
            onBack: vi.fn(),
            onSave,
            onToggleSimulator: vi.fn(),
            onOpenSimulator: vi.fn(),
            onPublish: vi.fn(),
            onDownload: vi.fn(),
            onImport: vi.fn(),
            onToggleTools: vi.fn(),
            onOpenIndex: vi.fn(),
          }}
        />
      </ThemeProvider>,
    );
    expect(screen.getByText('Bienvenida')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /guardar cambios/i }));
    expect(onSave).toHaveBeenCalledOnce();
  });
});
