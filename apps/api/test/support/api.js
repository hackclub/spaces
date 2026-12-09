import { useTestEnvironment } from './environment.js';
import { checkResponse } from './contract.js';

useTestEnvironment();

const { default: pg } = await import('../../src/lib/db.js');
const { default: knexConfig } = await import('../../knexfile.js');
const { createSession } = await import('../../src/modules/sessions/sessions.service.js');

export { pg };

export const resetDatabase = async () => {
  await pg.raw('drop schema if exists knex cascade');
  await pg.raw('drop schema public cascade');
  await pg.raw('create schema public');
  await pg.migrate.latest(knexConfig.migrations);
};

let userCount = 0;

export const createUser = async (fields = {}) => {
  userCount += 1;
  const [user] = await pg('users')
    .insert({
      email: `person${userCount}@example.com`,
      username: `person${userCount}`,
      hackclub_verification_status: 'verified_eligible',
      email_verified_at: new Date(),
      ...fields,
    })
    .returning('*');
  return user;
};

let roleCount = 0;

export const createRole = async ({ permissions = [], grants = [] } = {}) => {
  roleCount += 1;
  const [role] = await pg('roles')
    .insert({ name: `Test role ${roleCount}`, permissions, grants })
    .returning('*');
  return role;
};

export const createSpace = async (user, fields = {}) => {
  const [space] = await pg('spaces')
    .insert({
      user_id: user.id,
      type: 'code-server',
      name: 'robot-arm',
      workspace_dir: '/vercel/sandbox/robot-arm',
      sandbox_name: `space-test-${user.id}`,
      ...fields,
    })
    .returning('*');
  return space;
};

export const giveRole = (user, role) => pg('user_roles').insert({ user_id: user.id, role_id: role.id });

export const signIn = async (user) => `auth_token=${await createSession(user.id, 'email')}`;

export const startApi = async () => {
  const { default: app } = await import('../../src/app.js');
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;

  /**
   * @param {string} method
   * @param {string} path
   * @param {{ cookie?: string, body?: unknown, headers?: Record<string, string> }} [options]
   */
  const request = async (method, path, { cookie, body: given, headers: extra = {} } = {}) => {
    const body = method === 'GET' ? undefined : given;
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...extra,
        ...(cookie ? { cookie } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    const parsed = text ? JSON.parse(text) : null;
    checkResponse({
      method,
      path,
      status: response.status,
      contentType: response.headers.get('content-type'),
      body: parsed,
    });
    return { status: response.status, headers: response.headers, body: parsed };
  };

  const stop = async () => {
    await new Promise((resolve) => server.close(resolve));
    await pg.destroy();
  };

  return { request, stop };
};
