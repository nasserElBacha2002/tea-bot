import { describe, expect, it } from 'vitest';
import { isCanceledMonitoringRequest } from './useMonitoringLoads';

describe('isCanceledMonitoringRequest', () => {
  it('reconoce una cancelación de Axios por nombre', () => {
    const error = new Error('canceled');
    error.name = 'CanceledError';
    expect(isCanceledMonitoringRequest(error)).toBe(true);
  });

  it('no trata un fallo de red como cancelación', () => {
    expect(isCanceledMonitoringRequest(new Error('network'))).toBe(false);
  });
});
