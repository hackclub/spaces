import { z } from '../../lib/schemas.js';
import { BadRequest } from '../../lib/errors.js';

const rowId = z.number().int().positive().max(2147483647);
const NUMBER = z.string().regex(/^\d{1,18}$/);
const TEXT = z.string().max(255);

const microseconds = (sql) => `coalesce((extract(epoch from ${sql}) * 1000000)::bigint, 0)`;
const alphabetical = (sql) => `lower(coalesce(${sql}, '')) collate "C"`;

const NEWEST = {};
const OLDEST = { ascending: true };

export const USER_SORTS = {
  newest: NEWEST,
  oldest: OLDEST,
  active: { key: microseconds('max(coalesce(spaces.last_opened_at, spaces.started_at))'), value: NUMBER },
  spaces: { key: 'count(spaces.id)', value: NUMBER },
  storage: { key: 'coalesce(sum(spaces.stored_bytes), 0)::bigint', value: NUMBER },
  username: { key: alphabetical('users.username'), value: TEXT, ascending: true },
};

export const SPACE_SORTS = {
  newest: NEWEST,
  oldest: OLDEST,
  opened: { key: microseconds('coalesce(spaces.last_opened_at, spaces.started_at)'), value: NUMBER },
  owner: { key: alphabetical('users.username'), value: TEXT, ascending: true },
  type: { key: alphabetical('spaces.type'), value: TEXT, ascending: true },
};

const plainCursor = z.coerce.number().int().positive().nullable().catch(null);

export const readCursor = ({ key, value }, given) => {
  if (!key) return plainCursor.parse(given);
  if (given === undefined || given === null || given === '') return null;
  try {
    const [after, id] = z
      .tuple([value, rowId])
      .parse(JSON.parse(Buffer.from(z.string().parse(given), 'base64url').toString()));
    return { after, id };
  } catch {
    throw new BadRequest("That page isn't part of this list");
  }
};

export const nextCursor = ({ key }, row) =>
  key ? Buffer.from(JSON.stringify([String(row.sort_key), row.id])).toString('base64url') : row.id;

export const sortAndSkip = (query, { key, ascending = false }, { table, cursor, grouped = false }) => {
  const id = `${table}.id`;
  const past = ascending ? '>' : '<';
  if (!key) {
    if (cursor) query.where(id, past, cursor);
    query.orderBy(id, ascending ? 'asc' : 'desc');
    return;
  }
  query.select(query.client.raw(`${key} as sort_key`));
  if (cursor) {
    const condition = `(${key} ${past} ? or (${key} = ? and ${id} < ?))`;
    const values = [cursor.after, cursor.after, cursor.id];
    if (grouped) query.havingRaw(condition, values);
    else query.whereRaw(condition, values);
  }
  query.orderByRaw(`${key} ${ascending ? 'asc' : 'desc'}, ${id} desc`);
};
