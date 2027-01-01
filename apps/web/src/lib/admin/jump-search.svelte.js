export const SEARCH_WAIT_MS = 200;

export const keyOf = (result) => `${result.kind}-${(result.user ?? result.space).id}`;

export class JumpSearch {
  text = $state('');
  /** @type {any[]} */
  results = $state.raw([]);
  active = $state(-1);
  open = $state(false);
  error = $state('');

  #find;
  #choose;
  #timer;
  #latest = 0;
  #asking = false;
  #answered = false;
  #entered = false;

  /**
   * @param {(text: string) => Promise<any[]>} find
   * @param {(result: any) => void} choose
   */
  constructor(find, choose) {
    this.#find = find;
    this.#choose = choose;
  }

  type(text) {
    this.#forget();
    this.text = text;
    this.error = '';
    this.active = -1;
    if (text.trim()) {
      this.#timer = setTimeout(() => this.#search(), SEARCH_WAIT_MS);
    } else {
      this.#show([]);
    }
  }

  move(step) {
    const count = this.results.length;
    if (!count) return;
    this.open = true;
    this.active = this.active === -1 && step < 0 ? count - 1 : (this.active + step + count) % count;
  }

  enter() {
    if (!this.text.trim()) return;
    if (this.open && this.active >= 0) {
      this.choose(this.results[this.active]);
    } else if (!this.#answered) {
      this.#entered = true;
      if (!this.#asking) this.#search();
    } else if (this.results.length) {
      this.choose(this.results[0]);
    } else {
      this.error = 'Nothing found.';
    }
  }

  escape() {
    if (this.open) {
      this.#close();
    } else {
      this.type('');
    }
  }

  focus() {
    if (this.#answered) this.open = this.results.length > 0;
    else if (this.text.trim()) this.#search();
  }

  leave() {
    if (!this.#answered) this.#forget();
    this.#close();
  }

  choose(result) {
    this.type('');
    this.#choose(result);
  }

  #close() {
    this.open = false;
    this.active = -1;
  }

  #forget() {
    clearTimeout(this.#timer);
    this.#latest += 1;
    this.#asking = false;
    this.#answered = false;
    this.#entered = false;
  }

  #show(results) {
    const picked = this.results[this.active];
    this.active = picked ? results.findIndex((result) => keyOf(result) === keyOf(picked)) : -1;
    this.results = results;
    this.open = results.length > 0;
  }

  async #search() {
    clearTimeout(this.#timer);
    this.#latest += 1;
    const request = this.#latest;
    this.#asking = true;
    try {
      const results = await this.#find(this.text.trim());
      if (request !== this.#latest) return;
      this.#asking = false;
      this.#answered = true;
      this.#show(results);
      if (this.#entered) this.enter();
    } catch (err) {
      if (request !== this.#latest) return;
      this.#asking = false;
      this.#show([]);
      if (this.#entered) this.error = err.message;
      this.#entered = false;
    }
  }
}
