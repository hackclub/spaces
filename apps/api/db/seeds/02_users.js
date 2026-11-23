import crypto from 'crypto';
import { hashToken } from '../../src/lib/crypto.js';
import { SESSION_MAX_AGE } from '../../src/modules/sessions/sessions.service.js';
import { assertLocalDatabase } from './support/local-only.js';

const USERS = [
  { email: 'dev@example.com', username: 'dev', is_superadmin: true, beta_access: true, max_spaces: 10, max_running: 3 },
  { email: 'student@example.com', username: 'student' },
  { email: 'mod@example.com', username: 'moddy', role: 'Moderator' },
];

export const seed = async (knex) => {
  assertLocalDatabase(knex);

  const logins = [];
  for (const { role, ...fields } of USERS) {
    await knex('users')
      .insert({ hackclub_verification_status: 'verified_eligible', ...fields })
      .onConflict('email')
      .ignore();
    const user = await knex('users').where('email', fields.email).first('id', 'username');

    if (role) {
      const { id: roleId } = await knex('roles').where('name', role).first('id');
      await knex('user_roles')
        .insert({ user_id: user.id, role_id: roleId })
        .onConflict(['user_id', 'role_id'])
        .ignore();
    }

    const token = crypto.randomBytes(32).toString('hex');
    await knex('sessions').insert({
      user_id: user.id,
      token_hash: hashToken(token),
      expires_at: new Date(Date.now() + SESSION_MAX_AGE),
    });
    logins.push({ username: user.username, token });
  }

  console.log('To log in, run one of these in the browser console on the local website, then refresh:');
  for (const { username, token } of logins) {
    console.log(`  ${username}: document.cookie = "auth_token=${token}; path=/"`);
  }
};
