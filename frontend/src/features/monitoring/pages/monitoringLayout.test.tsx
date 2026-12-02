// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { formatNullableNumber } from '../monitoringDisplay';
import { MonitoringBadge, MonitoringSection } from './monitoringLayout';

describe('monitoringLayout', () => {
  it('muestra un guion cuando el número no está', () => {
    expect(formatNullableNumber(null)).toBe('—');
    expect(formatNullableNumber(4)).toBe(4);
  });

  it('renderiza una sección con su insignia', () => {
    render(
      <ThemeProvider theme={createTheme()}>
        <MonitoringSection title="Estado del bot">
          <MonitoringBadge value="UP" />
        </MonitoringSection>
      </ThemeProvider>,
    );
    expect(screen.getByText('Estado del bot')).toBeInTheDocument();
    expect(screen.getByText('Activo')).toBeInTheDocument();
  });
});
