import { AxiosError, CanceledError } from 'axios';
import { describe, expect, it } from 'vitest';
import { isApiError, isRequestCancelled } from './requestErrors';

describe('isApiError', () => {
  it('distingue un error de Axios de un error genérico', () => {
    expect(isApiError(new AxiosError('request failed'))).toBe(true);
    expect(isApiError(new Error('request failed'))).toBe(false);
  });
});

describe('isRequestCancelled', () => {
  it('reconoce una cancelación de Axios', () => {
    expect(isRequestCancelled(new CanceledError())).toBe(true);
  });

  it('reconoce una cancelación por nombre', () => {
    const error = new Error('canceled');
    error.name = 'CanceledError';
    expect(isRequestCancelled(error)).toBe(true);
  });

  it('no trata un fallo de red como cancelación', () => {
    expect(isRequestCancelled(new AxiosError('network'))).toBe(false);
  });
});
