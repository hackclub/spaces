import { GUI_HOME_DIR, editorWorkspaceDir } from '../../src/modules/spaces/workspace.js';
import { assertLocalDatabase } from './support/local-only.js';

const SPACES = {
  'dev@example.com': [
    {
      type: 'code-server',
      name: 'hackathon-site',
      workspace_dir: editorWorkspaceDir('hackathon-site'),
      is_favorite: true,
    },
    { type: 'blender', name: 'Blender', workspace_dir: GUI_HOME_DIR },
    { type: 'godot', name: 'Godot', workspace_dir: GUI_HOME_DIR },
  ],
  'student@example.com': [
    { type: 'code-server', name: 'robot-arm', workspace_dir: editorWorkspaceDir('robot-arm') },
    { type: 'kicad', name: 'KiCad', workspace_dir: GUI_HOME_DIR, locked: true },
  ],
};

export const seed = async (knex) => {
  assertLocalDatabase(knex);

  const moderator = await knex('users').where('email', 'mod@example.com').first('id');

  for (const [email, spaces] of Object.entries(SPACES)) {
    const user = await knex('users').where('email', email).first('id');
    const existing = await knex('spaces').where('user_id', user.id).first('id');
    if (existing) continue;

    await knex('spaces').insert(
      spaces.map(({ locked = false, ...space }) => ({
        ...space,
        user_id: user.id,
        ticket_login: true,
        ...(locked
          ? {
              locked_at: knex.fn.now(),
              locked_reason: 'Sample lock from the seed data',
              locked_by: moderator?.id ?? null,
            }
          : {}),
      })),
    );
  }
};
