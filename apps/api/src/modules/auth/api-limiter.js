import { AsyncLocalStorage } from 'node:async_hooks';
import { limiter } from '../../lib/http/rate-limit.js';
import { hitResult, postgresStore } from '../../lib/http/rate-limit-store.js';
import { getRequestToken } from '../../lib/http/request.js';
import { countHitAndFindSessionUser } from '../sessions/sessions.repo.js';

const NAME = 'api-ip';
const currentRequest = new AsyncLocalStorage();
const store = postgresStore(`${NAME}:`);

const increment = async (key) => {
  const req = currentRequest.getStore();
  const token = getRequestToken(req);
  if (!token || typeof token !== 'string') return store.increment(key);

  const { hit, user } = await countHitAndFindSessionUser(store.hitQuery(key), token);
  req.sessionUser = user;
  return hitResult(hit);
};

const limit = limiter({
  name: NAME,
  windowMs: 60 * 1000,
  max: 300,
  message: 'Too many requests. Please slow down and try again shortly.',
  store: { ...store, increment },
});

export const apiLimiter = (req, res, next) => currentRequest.run(req, () => limit(req, res, next));
