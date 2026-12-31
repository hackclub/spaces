import { AsyncLocalStorage } from 'async_hooks';

/** @type {AsyncLocalStorage<AbortSignal>} */
const deadline = new AsyncLocalStorage();

/**
 * @param {number} ms
 * @param {(AbortSignal | undefined)[]} others
 */
export const limitedTo = (ms, ...others) => {
  const signals = [AbortSignal.timeout(ms), deadline.getStore(), ...others];
  return AbortSignal.any(signals.filter((signal) => signal !== undefined));
};

/**
 * @template T
 * @param {Promise<T>} task
 * @param {AbortSignal} signal
 * @returns {Promise<T>}
 */
export const withinLimit = (task, signal) =>
  Promise.race([
    task,
    new Promise((resolve, reject) => {
      if (signal.aborted) reject(signal.reason);
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }),
  ]);

/**
 * @template T
 * @param {AbortSignal} signal
 * @param {(signal: AbortSignal) => Promise<T>} ask
 * @returns {Promise<T>}
 */
export const answerWithin = async (signal, ask) => {
  try {
    return await withinLimit(ask(signal), signal);
  } catch (err) {
    throw signal.aborted ? signal.reason : err;
  }
};

/**
 * @template T
 * @param {number} ms
 * @param {() => Promise<T>} task
 * @returns {Promise<T>}
 */
export const runWithin = (ms, task) => {
  const signal = limitedTo(ms);
  return withinLimit(deadline.run(signal, task), signal);
};

/**
 * @template T
 * @param {number} ms
 * @param {() => Promise<T>} task
 * @returns {Promise<T>}
 */
export const runOrCancel = async (ms, task) => {
  const failed = new AbortController();
  try {
    return await runWithin(ms, () => deadline.run(limitedTo(ms, failed.signal), task));
  } catch (err) {
    failed.abort(err);
    throw err;
  }
};

export const gotNoAnswer = (err) => err?.name === 'TimeoutError';
