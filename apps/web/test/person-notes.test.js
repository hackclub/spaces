import { beforeEach, describe, expect, test, vi } from 'vitest';

const api = vi.hoisted(() => ({ listNotes: vi.fn(), addNote: vi.fn(), deleteNote: vi.fn() }));
vi.mock('../src/lib/api/admin.js', () => api);

const { PersonNotes } = await import('../src/lib/admin/person-notes.svelte.js');

const note = (id, text = `Note ${id}`) => ({ id, text });
const failure = (message, status) => Object.assign(new Error(message), { status });

describe('PersonNotes', () => {
  beforeEach(() => vi.resetAllMocks());

  test('loads the notes of one person', async () => {
    api.listNotes.mockResolvedValue({ data: [note(2), note(1)] });
    const notes = new PersonNotes(12);
    expect(notes.items).toBe(null);
    await notes.load();
    expect(api.listNotes).toHaveBeenCalledWith(12);
    expect(notes.items).toEqual([note(2), note(1)]);
  });

  test('a new note goes on top and empties the field', async () => {
    api.listNotes.mockResolvedValue({ data: [note(1)] });
    api.addNote.mockResolvedValue({ data: note(2, 'Hello.') });
    const notes = new PersonNotes(12, 7);
    await notes.load();
    notes.draft = '  Hello. ';
    await notes.add();
    expect(api.addNote).toHaveBeenCalledWith(12, { text: 'Hello.', space_id: 7 });
    expect(notes.items).toEqual([note(2, 'Hello.'), note(1)]);
    expect([notes.draft, notes.adding, notes.addError]).toEqual(['', false, '']);
  });

  test('a blank note is an error, and a note that could not be saved stays in the field', async () => {
    api.listNotes.mockResolvedValue({ data: [] });
    const notes = new PersonNotes(12);
    await notes.load();
    notes.draft = ' \n ';
    await notes.add();
    expect(api.addNote).not.toHaveBeenCalled();
    expect(notes.addError).toBe('Write a note first.');

    api.addNote.mockRejectedValue(failure('Keep the note under 2000 characters', 400));
    notes.draft = 'Long.';
    await notes.add();
    expect([notes.draft, notes.addError, notes.items]).toEqual(['Long.', 'Keep the note under 2000 characters', []]);
  });

  test('a deleted note leaves the list, and one that is still there stays', async () => {
    api.listNotes.mockResolvedValue({ data: [note(2), note(1)] });
    const notes = new PersonNotes(12);
    await notes.load();
    api.deleteNote.mockRejectedValueOnce(failure('The network is down.', 0));
    await expect(notes.remove(note(2))).rejects.toThrow('The network is down.');
    expect(notes.items).toHaveLength(2);

    await notes.remove(note(2));
    expect(api.deleteNote).toHaveBeenLastCalledWith(12, 2);
    expect(notes.items).toEqual([note(1)]);

    api.deleteNote.mockRejectedValueOnce(failure('That note was already deleted', 404));
    await notes.remove(note(1));
    expect(notes.items).toEqual([]);
  });

  test('says when the notes could not be loaded, and hides when the person is off limits', async () => {
    api.listNotes.mockRejectedValueOnce(failure('The network is down.', 0));
    const notes = new PersonNotes(12);
    await notes.load();
    expect([notes.loadError, notes.hidden]).toEqual(['The network is down.', false]);

    api.listNotes.mockResolvedValueOnce({ data: [] });
    await notes.load();
    expect([notes.loadError, notes.items]).toEqual(['', []]);

    api.listNotes.mockRejectedValueOnce(failure('Only superadmins can manage people with roles', 403));
    const refused = new PersonNotes(1);
    await refused.load();
    expect(refused.hidden).toBe(true);
  });
});
