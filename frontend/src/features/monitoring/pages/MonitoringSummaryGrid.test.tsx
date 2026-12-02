// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { MonitoringSummaryGrid } from './MonitoringSummaryGrid';

describe('MonitoringSummaryGrid', () => {
  it('muestra las tarjetas del resumen operativo', () => {
    render(
      <ThemeProvider theme={createTheme()}>
        <MonitoringSummaryGrid
          opsLoading={false}
          cards={{
            messagesReceived: 12,
            messagesSent: 15,
            messagesAutomatic: 10,
            messagesManual: 5,
            deliveryFailedInPeriod: 1,
            activeConversations: 8,
            pendingHandoffs: 2,
            lastBotActivityAt: '2026-10-16T11:58:00.000Z',
          }}
        />
      </ThemeProvider>,
    );
    expect(screen.getByText('Mensajes recibidos')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
  });
});
