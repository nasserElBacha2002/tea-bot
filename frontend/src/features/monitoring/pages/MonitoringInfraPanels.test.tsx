// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import type { MonitoringOverview } from '../api/monitoringApi';
import { MonitoringConnectedServices } from './MonitoringInfraPanels';

describe('MonitoringInfraPanels', () => {
  it('muestra los servicios conectados del overview', () => {
    const data = {
      bot: { process: { up: true }, database: { ok: true }, operationalState: 'running' },
      monitoringEnabled: true,
      twilio: { status: 'UP' },
      jobs: { conversationRetention: { enabled: false, lastRun: null } },
    } as MonitoringOverview;
    render(
      <ThemeProvider theme={createTheme()}>
        <MonitoringConnectedServices data={data} sheets={null} />
      </ThemeProvider>,
    );
    expect(screen.getByText('Servicios conectados')).toBeInTheDocument();
    expect(screen.getByText('Servidor del bot')).toBeInTheDocument();
  });
});
