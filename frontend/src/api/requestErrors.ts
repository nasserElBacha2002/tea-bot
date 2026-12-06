import axios, { type AxiosError } from 'axios';

export function isApiError(error: unknown): error is AxiosError<unknown> {
  return axios.isAxiosError(error);
}

export function isRequestCancelled(error: unknown): boolean {
  return axios.isCancel(error) || (error instanceof Error && error.name === 'CanceledError');
}
