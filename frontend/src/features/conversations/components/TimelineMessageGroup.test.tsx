// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import type { ConversationMessage } from '../types/conversation.types';
import { TimelineMessageGroup } from './TimelineMessageGroup';

describe('TimelineMessageGroup', () => {
  it('muestra el cuerpo del mensaje del grupo', () => {
    const message: ConversationMessage = {
      id: 'm1',
      conversationId: 'c1',
      direction: 'inbound',
      senderType: 'user',
      body: 'hola desde el grupo',
      provider: 'twilio',
      providerMessageId: null,
      metadata: null,
      createdAt: '2026-10-16T12:00:00.000Z',
    };
    render(
      <ThemeProvider theme={createTheme()}>
        <TimelineMessageGroup
          role="user"
          messages={[message]}
          intraSearchTerm=""
          assignRef={vi.fn()}
        />
      </ThemeProvider>,
    );
    expect(screen.getByText('hola desde el grupo')).toBeInTheDocument();
  });
});
