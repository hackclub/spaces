import pg from '../db.js';

export const deleteExpiredRateLimits = () => pg('rate_limits').where('reset_at', '<', pg.fn.now()).delete();

export const hitResult = ({ hits, reset_at }) => ({ totalHits: hits, resetTime: new Date(reset_at) });

export const postgresStore = (prefix) => {
  let windowMs = 60 * 1000;

  const hitQuery = (key) =>
    pg.raw(
      `
      insert into rate_limits (key, hits, reset_at)
      values (?, 1, now() + ?::double precision * interval '1 millisecond')
      on conflict (key) do update set
        hits = case when rate_limits.reset_at <= now() then 1 else rate_limits.hits + 1 end,
        reset_at = case when rate_limits.reset_at <= now() then excluded.reset_at else rate_limits.reset_at end
      returning hits, reset_at
    `,
      [prefix + key, windowMs],
    );

  return {
    prefix,
    localKeys: false,
    hitQuery,

    init(options) {
      windowMs = options.windowMs;
    },

    async get(key) {
      const row = await pg('rate_limits')
        .where('key', prefix + key)
        .where('reset_at', '>', pg.fn.now())
        .first();

      if (!row) return undefined;

      return hitResult(row);
    },

    async increment(key) {
      const { rows } = await hitQuery(key);
      return hitResult(rows[0]);
    },

    async decrement(key) {
      await pg('rate_limits')
        .where('key', prefix + key)
        .where('reset_at', '>', pg.fn.now())
        .where('hits', '>', 0)
        .decrement('hits', 1);
    },

    async resetKey(key) {
      await pg('rate_limits')
        .where('key', prefix + key)
        .delete();
    },
  };
};
