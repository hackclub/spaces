import { AsyncLocalStorage } from 'node:async_hooks';
import pg from '../db.js';

/** @type {AsyncLocalStorage<{ queries: number, queryMs: number, waiting: Map<string, number> }>} */
const current = new AsyncLocalStorage();

pg.on('query', ({ __knexQueryUid: id }) => {
  const timing = current.getStore();
  if (!timing) return;
  timing.queries += 1;
  timing.waiting.set(id, performance.now());
});

const answered = ({ __knexQueryUid: id }) => {
  const timing = current.getStore();
  const sentAt = timing?.waiting.get(id);
  if (sentAt === undefined) return;
  timing.waiting.delete(id);
  timing.queryMs += performance.now() - sentAt;
};

pg.on('query-response', (response, query) => answered(query));
pg.on('query-error', (error, query) => answered(query));

const headerFor = ({ queries, queryMs }, totalMs) =>
  `total;dur=${totalMs.toFixed(1)}, db;dur=${queryMs.toFixed(1)};desc="${queries} ${queries === 1 ? 'query' : 'queries'}"`;

export const serverTiming = (req, res, next) => {
  const timing = { queries: 0, queryMs: 0, waiting: new Map() };
  const startedAt = performance.now();
  const { writeHead } = res;
  res.writeHead = (...args) => {
    if (req.user && !res.headersSent) res.setHeader('Server-Timing', headerFor(timing, performance.now() - startedAt));
    return writeHead.apply(res, args);
  };
  current.run(timing, next);
};
