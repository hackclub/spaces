export const speedUpLimits = (t) => {
  const limits = [];
  const original = AbortSignal.timeout;
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    limits.push(ms);
    return original.call(AbortSignal, Math.ceil(ms / 200));
  });
  return limits;
};

/** @param {{ signal?: AbortSignal }} [options] */
export const neverAnswers = ({ signal } = {}) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const keepAlive = setTimeout(resolve, 5000);
    signal?.addEventListener('abort', () => {
      clearTimeout(keepAlive);
      reject(signal.reason);
    });
  });

/** @param {{ signal: AbortSignal }} options */
export const stopsHalfway = ({ signal }) =>
  neverAnswers({ signal }).catch(() => {
    throw new Error('The answer was cut off');
  });

export const recordLogs = (t) => {
  const lines = [];
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write;
    t.mock.method(stream, 'write', (chunk, ...rest) => {
      lines.push(String(chunk));
      return write.call(stream, chunk, ...rest);
    });
  }
  return lines;
};
