const DEFAULT_TIMEOUT_MS = 10000;
const RETRY_DELAY_MS = 300;
const RETRY_STATUSES = new Set([502, 503, 504]);

const hostOf = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return 'the server';
  }
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @typedef {RequestInit & { timeoutMs?: number, retries?: number }} RequestOptions */
/** @typedef {Omit<Response, 'json'> & { json(): Promise<any> }} JsonResponse */

/**
 * @param {string | URL} url
 * @param {RequestOptions} [options]
 * @returns {Promise<JsonResponse>}
 */
export const httpRequest = async (url, { timeoutMs = DEFAULT_TIMEOUT_MS, retries = 0, ...init } = {}) => {
  for (let attempt = 0; ; attempt++) {
    const retry = attempt < retries;
    try {
      const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (retry && RETRY_STATUSES.has(response.status)) {
        await response.body?.cancel().catch(() => {});
        await wait(RETRY_DELAY_MS * (attempt + 1));
        continue;
      }
      return response;
    } catch (err) {
      if (retry) {
        await wait(RETRY_DELAY_MS * (attempt + 1));
        continue;
      }
      const message =
        err?.name === 'TimeoutError'
          ? `${hostOf(url)} did not answer within ${timeoutMs} ms`
          : `Request to ${hostOf(url)} failed: ${err?.message || err}`;
      throw new Error(message, { cause: err });
    }
  }
};

/**
 * @param {string | URL} url
 * @param {RequestOptions} [options]
 * @returns {Promise<any>}
 */
export const fetchJson = async (url, options) => {
  const response = await httpRequest(url, options);
  if (!response.ok) {
    throw Object.assign(new Error(`${hostOf(url)} answered ${response.status}`), { status: response.status });
  }
  return response.json();
};
