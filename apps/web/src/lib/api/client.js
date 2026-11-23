import { API_BASE, ERROR_MESSAGES } from '../../config.js';

const DEFAULT_ERROR = 'Something went wrong. Try again in a moment.';
const unauthorizedListeners = new Set();

export class ApiError extends Error {
  constructor(message, status, data = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }

  get network() {
    return this.status === 0;
  }
}

export function onUnauthorized(listener) {
  unauthorizedListeners.add(listener);
  return () => unauthorizedListeners.delete(listener);
}

export function apiUrl(path) {
  return `${API_BASE}${path}`;
}

/**
 * @param {string} path
 * @param {{ method?: string, body?: unknown }} [options]
 */
export async function send(path, { method = 'GET', body } = {}) {
  /** @type {RequestInit} */
  const options = { method };
  if (body !== undefined) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(apiUrl(path), options);
  } catch {
    throw new ApiError(ERROR_MESSAGES.NETWORK_ERROR, 0);
  }
  if (response.status === 401) unauthorizedListeners.forEach((listener) => listener());
  return response;
}

export async function failure(response, fallback = DEFAULT_ERROR) {
  const data = await response.json().catch(() => ({}));
  return new ApiError(data.message || data.error || fallback, response.status, data);
}

export async function request(path, options = {}) {
  const response = await send(path, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) {
    throw new ApiError(data.message || data.error || options.fallback || DEFAULT_ERROR, response.status, data);
  }
  return data;
}

export function errorMessage(err, fallback, networkFallback) {
  if (err?.network) return networkFallback ?? err.message;
  return err?.data?.message || err?.data?.error || fallback;
}

export async function requestData(path, options = {}) {
  const { data, ...rest } = await request(path, options);
  return data && typeof data === 'object' && !Array.isArray(data) ? { ...rest, ...data } : { ...rest, data };
}
