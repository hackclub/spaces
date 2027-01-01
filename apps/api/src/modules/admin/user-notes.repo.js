import pg from '../../lib/db.js';

const notes = () =>
  pg('user_notes as note')
    .leftJoin('users as author', 'author.id', 'note.author_id')
    .leftJoin('spaces', 'spaces.id', 'note.space_id')
    .leftJoin('deleted_spaces', 'deleted_spaces.space_id', 'note.space_id')
    .select(
      'note.id',
      'note.text',
      'note.created_at',
      'note.author_id',
      'note.space_id',
      'author.username as author',
      pg.raw('coalesce(spaces.name, deleted_spaces.name) as space_name'),
      pg.raw('coalesce(spaces.type, deleted_spaces.type) as space_type'),
    );

export const listUserNotes = (userId) => notes().where('note.user_id', userId).orderBy('note.id', 'desc');

export const findUserNote = (userId, noteId) => notes().where({ 'note.user_id': userId, 'note.id': noteId }).first();

export const addUserNote = async ({ userId, spaceId, authorId, text }) => {
  const [{ id }] = await pg('user_notes')
    .insert({ user_id: userId, space_id: spaceId, author_id: authorId, text })
    .returning('id');
  return findUserNote(userId, id);
};

export const deleteUserNote = (noteId) => pg('user_notes').where('id', noteId).delete();
