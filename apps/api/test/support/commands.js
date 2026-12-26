export const finished = ({ exitCode = 0, stdout = '', stderr = '' } = {}) => {
  const lines = [
    { stream: 'stdout', data: stdout },
    { stream: 'stderr', data: stderr },
  ].filter(({ data }) => data);
  return {
    logs: () =>
      Object.assign(
        (async function* () {
          yield* lines;
        })(),
        { close: () => {} },
      ),
    wait: async () => ({ exitCode }),
    kill: async () => {},
  };
};
