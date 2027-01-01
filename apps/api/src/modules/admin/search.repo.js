import pg from '../../lib/db.js';
import { likePattern } from '../../lib/validation.js';
import { SPACE_SORTS, USER_SORTS } from './list-sorting.js';
import { listSpacesWithOwners, listUsersWithActivity } from './admin.repo.js';

const SHOWN_OF_EACH = 5;
const MAX_ID = 2147483647;
const RANK = { id: 0, unique: 1, name: 2, start: 3, part: 4 };

const readSearch = (text) => {
  const words = text.toLowerCase().replace(/^#(?=\d+$)/, '');
  const id = /^\d+$/.test(words) && Number(words) <= MAX_ID ? Number(words) : 0;
  return { words, id, part: likePattern(words) };
};

const findBest = (rows, { words, id, part }, { unique, name, parts }) =>
  rows
    .where((match) => {
      match.where('id', id);
      for (const column of parts) match.orWhereRaw('lower(??) like ?', [column, part]);
    })
    .select(
      'id',
      pg.raw(
        `case
          when id = ? then ${RANK.id}
          when ? in (${unique.map(() => 'lower(??)').join(', ')}) then ${RANK.unique}
          when lower(??) = ? then ${RANK.name}
          when lower(??) like ? then ${RANK.start}
          else ${RANK.part}
        end as rank`,
        [id, words, ...unique, name, words, name, part.slice(1)],
      ),
    )
    .orderBy('rank')
    .orderBy('id', 'desc')
    .limit(SHOWN_OF_EACH);

const withRows = async (found, listRows) => {
  if (!found.length) return [];
  const rows = await listRows(found.map(({ id }) => id));
  return found
    .map(({ id, rank }) => ({ rank, row: rows.find((row) => row.id === id) }))
    .filter(({ row }) => row !== undefined);
};

const searchPeople = async (search, staffPermissionKeys) => {
  const found = await findBest(pg('users'), search, {
    unique: ['username', 'email'],
    name: 'username',
    parts: ['username', 'email'],
  });
  const people = await withRows(found, (ids) =>
    listUsersWithActivity(staffPermissionKeys, { ids, sort: USER_SORTS.newest, limit: ids.length }),
  );
  return people.map(({ rank, row }) => ({ rank, kind: 'person', user: row }));
};

const searchSpaces = async (search) => {
  const found = await findBest(pg('spaces').where('creating', false), search, {
    unique: ['sandbox_name'],
    name: 'name',
    parts: ['name', 'sandbox_name'],
  });
  const spaces = await withRows(found, (ids) =>
    listSpacesWithOwners({ ids, sort: SPACE_SORTS.newest, limit: ids.length }),
  );
  return spaces.map(({ rank, row }) => ({ rank, kind: 'space', space: row }));
};

/**
 * @param {string} text
 * @param {{ people: boolean, spaces: boolean, staffPermissionKeys: string[] }} options
 * @returns {Promise<any[]>}
 */
export const searchEverything = async (text, { people, spaces, staffPermissionKeys }) => {
  const search = readSearch(text);
  const found = await Promise.all([
    people ? searchPeople(search, staffPermissionKeys) : [],
    spaces ? searchSpaces(search) : [],
  ]);
  return found
    .flat()
    .sort((a, b) => a.rank - b.rank)
    .map(({ rank, ...result }) => result);
};
