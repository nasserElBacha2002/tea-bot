// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { MonitoringActivityPanels } from './MonitoringActivityPanels';

describe('MonitoringActivityPanels', () => {
  it('muestra actividad, cierres y atención humana vacíos', () => {
    render(
      <ThemeProvider theme={createTheme()}>
        <MonitoringActivityPanels summary={null} daily={null} conversations={null} handoffs={null} />
      </ThemeProvider>,
    );
    expect(screen.getByText('Actividad histórica')).toBeInTheDocument();
    expect(screen.getByText('Cómo terminaron las conversaciones')).toBeInTheDocument();
    expect(screen.getByText('Atención humana')).toBeInTheDocument();
  });
});
