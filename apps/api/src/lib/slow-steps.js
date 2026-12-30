import { newStepTimes, recordTimesIn, timeStep } from './step-times.js';

const SLOW_STEP_MS = 10 * 1000;

/**
 * @template T
 * @param {{ info: Function, warn: Function }} log
 * @param {string} step
 * @param {() => T | PromiseLike<T>} task
 * @param {{ slowMs?: number, [detail: string]: any }} [options]
 * @returns {Promise<T>}
 */
export const watchStep = async (log, step, task, { slowMs = SLOW_STEP_MS, ...details } = {}) => {
  const startedAt = Date.now();
  let slow = false;
  const timer = setTimeout(() => {
    slow = true;
    log.warn('A step is taking long', { step, ...details, afterMs: slowMs });
  }, slowMs);
  try {
    return await task();
  } finally {
    clearTimeout(timer);
    if (slow) log.info('A slow step ended', { step, ...details, tookMs: Date.now() - startedAt });
  }
};

/**
 * @param {{ info: Function, warn: Function }} log
 * @param {Record<string, any>} details
 */
export const watchSteps = (log, details) => {
  const steps = {
    /** @type {string | null} */
    failed: null,
    times: newStepTimes(),
    /**
     * @template T
     * @param {string} step
     * @param {() => T | PromiseLike<T>} task
     * @param {{ slowMs?: number }} [options]
     * @returns {Promise<T>}
     */
    run: async (step, task, options = {}) => {
      try {
        return await recordTimesIn(steps.times, () =>
          timeStep(step, () => watchStep(log, step, task, { ...details, ...options })),
        );
      } catch (err) {
        steps.failed ??= step;
        throw err;
      }
    },
  };
  return steps;
};
