import { AsyncLocalStorage } from 'node:async_hooks';

/** @typedef {{ steps: Map<string, number>, commands: number, commandsMs: number }} StepTimes */

/** @type {AsyncLocalStorage<StepTimes>} */
const current = new AsyncLocalStorage();

/** @returns {StepTimes} */
export const newStepTimes = () => ({ steps: new Map(), commands: 0, commandsMs: 0 });

/**
 * @template T
 * @param {StepTimes} times
 * @param {() => T} task
 * @returns {T}
 */
export const recordTimesIn = (times, task) => current.run(times, task);

/**
 * @template T
 * @param {string} step
 * @param {() => T | PromiseLike<T>} task
 * @returns {Promise<T>}
 */
export const timeStep = async (step, task) => {
  const times = current.getStore();
  const startedAt = performance.now();
  try {
    return await task();
  } finally {
    if (times) times.steps.set(step, (times.steps.get(step) ?? 0) + performance.now() - startedAt);
  }
};

/**
 * @template T
 * @param {() => T | PromiseLike<T>} send
 * @returns {Promise<T>}
 */
export const timeCommand = async (send) => {
  const times = current.getStore();
  const startedAt = performance.now();
  try {
    return await send();
  } finally {
    if (times) {
      times.commands += 1;
      times.commandsMs += performance.now() - startedAt;
    }
  }
};

export const AVERAGE_COMMAND = 'send one command (average)';

/** @param {StepTimes} times */
export const stepsInMs = ({ steps, commands, commandsMs }) =>
  Object.fromEntries(
    [...steps, ...(commands ? [/** @type {const} */ ([AVERAGE_COMMAND, commandsMs / commands])] : [])].map(
      ([step, ms]) => [step, Math.round(ms)],
    ),
  );
