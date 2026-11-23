import { assertLocalDatabase } from './support/local-only.js';

const ROLES = [
  {
    name: 'Admin',
    description: 'Everything admins could do before roles existed',
    permissions: [
      'stats.view',
      'usage.view',
      'users.view',
      'spaces.view',
      'users.limits',
      'users.sign_out',
      'users.stop_spaces',
      'spaces.skip_verification',
      'sandbox.view',
    ],
  },
  {
    name: 'Moderator',
    description: 'Looks into reports: locks spaces and checks their files',
    permissions: [
      'users.view',
      'spaces.view',
      'moderation.lock',
      'moderation.files',
      'moderation.full_access',
      'logs.view',
    ],
  },
  {
    name: 'Dev',
    description: 'Keeps the machines and templates running',
    permissions: ['spaces.view', 'sandbox.view', 'templates.manage'],
  },
];

export const seed = async (knex) => {
  assertLocalDatabase(knex);
  await knex('roles').insert(ROLES).onConflict('name').ignore();
};
