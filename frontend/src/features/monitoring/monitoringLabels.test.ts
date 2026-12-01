import { describe, expect, it } from 'vitest';
import {
  formatDiagnosisStatus,
  formatDiagnosisSummary,
  formatMonitoringBadgeLabel,
} from './monitoringLabels';

describe('monitoringLabels', () => {
  it('traduce badges técnicos', () => {
    expect(formatMonitoringBadgeLabel('UP')).toBe('Activo');
    expect(formatMonitoringBadgeLabel('DB_ISSUE')).toBe('Problema de BD');
    expect(formatMonitoringBadgeLabel('TWILIO_AND_DB_OK')).toBe('Twilio y BD alineados');
  });

  it('traduce diagnóstico de salud', () => {
    expect(formatDiagnosisStatus('HEALTHY')).toBe('Todo en orden');
    expect(formatDiagnosisStatus('PROVIDER_ISSUE')).toBe('Posible problema del proveedor');
  });

  it('traduce resúmenes legacy en inglés', () => {
    expect(formatDiagnosisSummary('Signals are within expected bounds')).toContain('esperado');
    expect(
      formatDiagnosisSummary('Las señales están dentro de lo esperado.'),
    ).toBe('Las señales están dentro de lo esperado.');
  });
});