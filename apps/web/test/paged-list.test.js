import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { PagedList, SEARCH_WAIT_MS } from '../src/lib/admin/paged-list.svelte.js';

const rowsFrom = (first, count) => Array.from({ length: count }, (_, index) => ({ id: first - index }));

const server = () => {
  const calls = [];
  const fetchPage = vi.fn((query) => new Promise((resolve, reject) => calls.push({ query, resolve, reject })));
  const answer = async (index, data, { next_cursor = null, matching = data.length, total = 9 } = {}) => {
    calls[index].resolve({ data, next_cursor, summary: { matching, total } });
    await vi.advanceTimersByTimeAsync(0);
  };
  return { calls, fetchPage, answer };
};

describe('PagedList', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  test('asks for nothing until it is shown', () => {
    const { fetchPage } = server();
    const list = new PagedList(fetchPage);
    list.refresh();
    expect(fetchPage).not.toHaveBeenCalled();
    expect(list.current).toBe(false);
  });

  test('loads the first page with the counts, then more without them', async () => {
    const { calls, fetchPage, answer } = server();
    const list = new PagedList(fetchPage);
    list.show({ sort: 'opened' });
    expect(calls[0].query).toEqual({ sort: 'opened', limit: 100, summary: true });
    await answer(0, rowsFrom(250, 100), { next_cursor: 'abc', matching: 150 });
    expect(list.current).toBe(true);
    expect(list.left).toBe(50);

    list.more();
    expect(calls[1].query).toEqual({ sort: 'opened', limit: 100, cursor: 'abc' });
    await answer(1, [{ id: 151 }, ...rowsFrom(150, 50)]);
    expect(list.rows).toHaveLength(150);
    expect(list.left).toBe(0);
  });

  test('waits for typing to stop, but not for a changed filter', async () => {
    const { fetchPage, answer } = server();
    const list = new PagedList(fetchPage);
    list.show({ search: undefined, type: undefined });
    await answer(0, rowsFrom(3, 3));

    list.show({ search: 'r', type: undefined });
    list.show({ search: 'ro', type: undefined });
    expect(list.current).toBe(false);
    await vi.advanceTimersByTimeAsync(SEARCH_WAIT_MS - 1);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(fetchPage.mock.lastCall[0].search).toBe('ro');

    list.show({ search: 'ro', type: 'kicad' });
    expect(fetchPage).toHaveBeenCalledTimes(3);
  });

  test('ignores an answer that arrives after a newer question', async () => {
    const { fetchPage, answer, calls } = server();
    const list = new PagedList(fetchPage);
    list.show({ type: 'kicad' });
    list.show({ type: 'godot' });
    await answer(1, [{ id: 2 }]);
    await answer(0, [{ id: 1 }]);
    expect(list.rows).toEqual([{ id: 2 }]);

    list.show({ type: 'blender' });
    list.show({ type: 'love' });
    await answer(3, [{ id: 4 }]);
    calls[2].reject(new Error('Too late'));
    await vi.advanceTimersByTimeAsync(0);
    expect(list.error).toBe('');
    expect(list.rows).toEqual([{ id: 4 }]);
  });

  test('showing the same list again refreshes as many rows as there were', async () => {
    const { calls, fetchPage, answer } = server();
    const list = new PagedList(fetchPage);
    list.show({ sort: 'newest' });
    await answer(0, rowsFrom(900, 100), { next_cursor: 801, matching: 700 });
    for (let page = 1; page < 6; page += 1) {
      list.more();
      await answer(page, rowsFrom(900 - page * 100, 100), { next_cursor: 801 - page * 100 });
    }
    expect(list.rows).toHaveLength(600);

    list.show({ sort: 'newest' });
    expect(list.current).toBe(true);
    expect(calls[6].query.limit).toBe(500);
    await answer(6, rowsFrom(900, 500), { next_cursor: 401, matching: 700 });
    expect(calls[7].query).toEqual({ sort: 'newest', limit: 100, cursor: 401 });
    await answer(7, rowsFrom(400, 100), { next_cursor: 301 });
    expect(list.rows).toHaveLength(600);
    expect(list.left).toBe(100);
  });

  test('deleted rows go right away and leave the counts right', async () => {
    const { fetchPage, answer } = server();
    const list = new PagedList(fetchPage);
    list.show({});
    await answer(0, rowsFrom(3, 3), { matching: 3, total: 9 });
    list.remove([3, 1, 77]);
    expect(list.rows).toEqual([{ id: 2 }]);
    expect(list.summary).toEqual({ matching: 1, total: 7 });
  });

  test('says when loading failed, and trying again picks up where it stopped', async () => {
    const { calls, fetchPage, answer } = server();
    const list = new PagedList(fetchPage);
    list.show({});
    calls[0].reject(new Error('The server is down'));
    await vi.advanceTimersByTimeAsync(0);
    expect([list.error, list.current, list.busy]).toEqual(['The server is down', false, '']);

    list.retry();
    expect([list.error, list.busy]).toEqual(['', 'list']);
    await answer(1, rowsFrom(200, 100), { next_cursor: 101, matching: 120 });
    list.more();
    calls[2].reject(new Error('Still down'));
    await vi.advanceTimersByTimeAsync(0);
    expect([list.error, list.current, list.rows.length]).toEqual(['Still down', true, 100]);
    list.retry();
    expect(calls[3].query.cursor).toBe(101);
  });
});
