import createClient from 'openapi-fetch';
import { API_BASE, ERROR_MESSAGES } from '../../config.js';

const DEFAULT_ERROR = 'Something went wrong. Try again in a moment.';
const unauthorizedListeners = new Set();

/** @typedef {import('./schema').paths} paths */

/**
 * @template {keyof paths} P
 * @template {keyof paths[P]} M
 * @typedef {paths[P][M] extends { requestBody?: { content: { 'application/json': infer B } } } ? B : never} BodyOf
 */

/**
 * @template {keyof paths} P
 * @template {keyof paths[P]} M
 * @typedef {paths[P][M] extends { parameters: { query?: infer Q } } ? Q : never} QueryOf
 */

/**
 * @template T
 * @typedef {T extends { data: infer D } ? (D extends readonly unknown[] ? T : Omit<T, 'data'> & NonNullable<D>) : T} Flat
 */

/**
 * @param {RequestInfo} input
 * @param {RequestInit} [options]
 */
const request = async (input, options) => {
  const sentAt = performance.now();
  const response = await globalThis.fetch(input, options);
  if (response.status === 401) unauthorizedListeners.forEach((listener) => listener({ sentAt }));
  return response;
};

/** @type {import('openapi-fetch').Client<paths>} */
export const api = createClient({
  baseUrl: `${globalThis.location?.origin ?? 'http://localhost'}${API_BASE}`,
  fetch: (input) => request(input),
});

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
  try {
    return await request(apiUrl(path), options);
  } catch {
    throw new ApiError(ERROR_MESSAGES.NETWORK_ERROR, 0);
  }
}

export async function failure(response, fallback = DEFAULT_ERROR) {
  const data = await response.json().catch(() => ({}));
  return new ApiError(data.message || data.error || fallback, response.status, data);
}

export function errorMessage(err, fallback, networkFallback) {
  if (err?.network) return networkFallback ?? err.message;
  return err?.data?.message || err?.data?.error || fallback;
}

/**
 * @template {{ data?: unknown, error?: unknown, response: Response }} R
 * @param {Promise<R>} pending
 * @param {string} [fallback]
 * @returns {Promise<NonNullable<R['data']>>}
 */
export async function unwrap(pending, fallback) {
  let result;
  try {
    result = await pending;
  } catch {
    throw new ApiError(ERROR_MESSAGES.NETWORK_ERROR, 0);
  }
  const { data, error, response } = result;
  const body = /** @type {any} */ (error && typeof error === 'object' ? error : (data ?? {}));
  if (!response.ok || body.success === false) {
    throw new ApiError(body.message || body.error || fallback || DEFAULT_ERROR, response.status, body);
  }
  return /** @type {NonNullable<R['data']>} */ (data);
}

/**
 * @template T
 * @param {Promise<T>} pending
 * @returns {Promise<Flat<T>>}
 */
export async function flatten(pending) {
  const { data, ...rest } = /** @type {any} */ (await pending);
  return data && typeof data === 'object' && !Array.isArray(data) ? { ...rest, ...data } : { ...rest, data };
}
