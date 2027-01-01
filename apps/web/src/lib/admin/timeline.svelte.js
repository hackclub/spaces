const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export class Timeline {
  /** @type {any[] | null} */
  entries = $state.raw(null);
  /** @type {'' | 'first' | 'more'} */
  busy = $state('');
  error = $state('');
  /** @type {string | null} */
  next = $state(null);

  #fetchPage;
  #latest = 0;

  /** @param {(query: { tz: string, cursor?: string }) => Promise<{ data: any[], next_cursor: string | null }>} fetchPage */
  constructor(fetchPage) {
    this.#fetchPage = fetchPage;
  }

  load() {
    return this.#ask('first', {}, ({ data, next_cursor: next }) => {
      const loaded = this.entries ?? [];
      const last = data[data.length - 1]?.key;
      const overlap = next ? loaded.findIndex(({ key }) => key === last) : -1;
      if (overlap === -1) {
        this.entries = data;
        this.next = next;
      } else {
        this.entries = [...data, ...loaded.slice(overlap + 1)];
      }
    });
  }

  more() {
    if (this.busy || !this.next) return;
    return this.#ask('more', { cursor: this.next }, ({ data, next_cursor: next }) => {
      const known = new Set(this.entries?.map(({ key }) => key));
      this.entries = [...(this.entries ?? []), ...data.filter(({ key }) => !known.has(key))];
      this.next = next;
    });
  }

  async #ask(busy, query, show) {
    this.#latest += 1;
    const request = this.#latest;
    this.busy = busy;
    this.error = '';
    try {
      const page = await this.#fetchPage({ tz: timeZone(), ...query });
      if (request === this.#latest) show(page);
    } catch (err) {
      if (request === this.#latest) this.error = err.message;
    } finally {
      if (request === this.#latest) this.busy = '';
    }
  }
}
