import { addNote, deleteNote, listNotes } from '../api/admin.js';

export class PersonNotes {
  /** @type {any[] | null} */
  items = $state.raw(null);
  draft = $state('');
  adding = $state(false);
  addError = $state('');
  loadError = $state('');
  hidden = $state(false);

  #userId;
  #spaceId;

  /**
   * @param {number} userId
   * @param {number | null} [spaceId]
   */
  constructor(userId, spaceId = null) {
    this.#userId = userId;
    this.#spaceId = spaceId;
  }

  async load() {
    try {
      this.items = (await listNotes(this.#userId)).data;
      this.loadError = '';
    } catch (err) {
      if (err.status === 403) this.hidden = true;
      else this.loadError = err.message;
    }
  }

  async add() {
    const text = this.draft.trim();
    if (!text) {
      this.addError = 'Write a note first.';
      return;
    }
    this.adding = true;
    this.addError = '';
    try {
      const { data } = await addNote(this.#userId, { text, space_id: this.#spaceId });
      this.items = [data, ...(this.items ?? [])];
      this.draft = '';
    } catch (err) {
      this.addError = err.message;
    } finally {
      this.adding = false;
    }
  }

  /** @param {{ id: number }} note */
  async remove(note) {
    try {
      await deleteNote(this.#userId, note.id);
    } catch (err) {
      if (err.status !== 404) throw err;
    }
    this.items = (this.items ?? []).filter((item) => item.id !== note.id);
  }
}
