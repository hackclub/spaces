import { PAGE_SIZE } from './helpers.js';

const MAX_LIMIT = 500;
export const SEARCH_WAIT_MS = 300;

const withoutRepeats = (rows) => [...new Map(rows.map((row) => [row.id, row])).values()];

export class PagedList {
  /** @type {any[]} */
  rows = $state.raw([]);
  /** @type {any} */
  summary = $state.raw(null);
  /** @type {'' | 'list' | 'refresh' | 'more'} */
  busy = $state('');
  error = $state('');
  current = $state(false);

  #fetchPage;
  #query = null;
  #cursor = null;
  #latest = 0;
  #timer;
  #again = () => {};

  /** @param {(query: any) => Promise<{ data: any[], next_cursor?: any, summary?: any }>} fetchPage */
  constructor(fetchPage) {
    this.#fetchPage = fetchPage;
  }

  get left() {
    return this.#cursor ? Math.max(0, (this.summary?.matching ?? 0) - this.rows.length) : 0;
  }

  show(query) {
    const before = this.#query;
    if (before && JSON.stringify(before) === JSON.stringify(query) && (this.current || this.busy)) {
      if (this.current) this.refresh();
      return;
    }
    const typing = Boolean(before) && before.search !== query.search;
    this.#query = query;
    this.current = false;
    this.#latest += 1;
    clearTimeout(this.#timer);
    if (typing) {
      this.busy = 'list';
      this.error = '';
      this.#timer = setTimeout(() => this.#load(PAGE_SIZE, 'list'), SEARCH_WAIT_MS);
    } else {
      this.#load(PAGE_SIZE, 'list');
    }
  }

  refresh() {
    if (!this.#query) return;
    clearTimeout(this.#timer);
    if (!this.current) {
      this.#load(PAGE_SIZE, 'list');
      return;
    }
    const pages = Math.ceil(this.rows.length / PAGE_SIZE) + (this.busy === 'more' ? 1 : 0);
    this.#load(Math.max(pages, 1) * PAGE_SIZE, 'refresh');
  }

  more() {
    if (this.current && this.#cursor && this.busy !== 'more') this.#load(PAGE_SIZE, 'more');
  }

  retry() {
    this.#again();
  }

  remove(ids) {
    const gone = new Set(ids);
    const kept = this.rows.filter((row) => !gone.has(row.id));
    const removed = this.rows.length - kept.length;
    this.rows = kept;
    if (this.summary) {
      this.summary = {
        ...this.summary,
        matching: this.summary.matching - removed,
        total: this.summary.total - removed,
      };
    }
  }

  async #load(count, kind) {
    this.#latest += 1;
    const request = this.#latest;
    const more = kind === 'more';
    this.busy = kind;
    this.error = '';
    this.#again = () => this.#load(count, kind);
    try {
      let rows = more ? this.rows : [];
      let cursor = more ? this.#cursor : null;
      let summary = more ? this.summary : null;
      const wanted = rows.length + count;
      do {
        const page = await this.#fetchPage({
          ...this.#query,
          limit: Math.min(wanted - rows.length, MAX_LIMIT),
          ...(cursor ? { cursor } : { summary: true }),
        });
        if (request !== this.#latest) return;
        rows = withoutRepeats([...rows, ...page.data]);
        cursor = page.next_cursor ?? null;
        summary ??= page.summary;
      } while (!more && cursor && rows.length < wanted);
      this.#cursor = cursor;
      this.rows = rows;
      this.summary = summary;
      this.current = true;
      this.busy = '';
    } catch (err) {
      if (request !== this.#latest) return;
      this.error = err.message;
      this.busy = '';
    }
  }
}
