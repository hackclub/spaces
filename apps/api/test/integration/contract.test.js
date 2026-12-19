import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

describe('the API answers the way docs/api/openapi.yaml says', { skip: needsDatabase }, () => {
  let api;
  let contract;
  let request;
  let stop;
  let cookie;
  let ownSpace;
  let lockedSpace;
  let otherUser;

  before(async () => {
    api = await import('../support/api.js');
    contract = await import('../support/contract.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());

    const admin = await api.createUser({
      is_superadmin: true,
      slack_id: 'U0CONTRACT',
      slack_display_name: 'Contract Tester',
      slack_avatar_url: 'https://example.com/avatar.png',
      vscode_extensions: 'esbenp.prettier-vscode',
    });
    cookie = await api.signIn(admin);
    await api.signIn(admin);
    ownSpace = await api.createSpace(admin, { is_favorite: true, last_opened_at: new Date() });
    await api.createSpace(admin, { name: 'game', type: 'godot', sandbox_name: `space-test-godot-${admin.id}` });

    otherUser = await api.createUser({ hackclub_verification_status: 'needs_submission' });
    lockedSpace = await api.createSpace(otherUser, {
      sandbox_name: `space-test-locked-${otherUser.id}`,
      locked_at: new Date(),
      locked_reason: 'Testing',
    });
    const role = await api.createRole({ permissions: ['stats.view'] });
    await api.giveRole(otherUser, role);
  });

  after(() => stop?.());

  const call = async (method, path, body) => {
    const before = contract.checked.size;
    const answer = await request(method, path, { cookie, body });
    assert.ok(answer.status >= 200 && answer.status < 300, `${method} ${path} answered ${answer.status}`);
    const match = contract.matchOperation(method, path);
    const label = `${match.method.toUpperCase()} ${match.template} ${answer.status}`;
    assert.ok(
      contract.checked.has(label) || contract.checked.size > before,
      `${label} has no response schema in docs/api/openapi.yaml`,
    );
    return answer.body;
  };

  test('your account', async () => {
    const me = await call('GET', '/users/me');
    assert.equal(me.data.slack_display_name, 'Contract Tester');
    await call('GET', '/users/limits');
    await call('GET', '/users/sessions');
    await call('PATCH', '/users/me', { theme: 'nord' });
    await call('POST', '/users/hackatime-prompt');
  });

  test('your spaces', async () => {
    await call('GET', '/spaces');
    await call('GET', '/spaces/types');
    await call('PATCH', `/spaces/${ownSpace.id}`, { name: 'robot-arm-2' });
    await call('POST', `/spaces/${ownSpace.id}/favorite`);
  });

  test('your club', async () => {
    await call('GET', '/clubs/me');
  });

  test('connections', async () => {
    await call('GET', '/oauth/status');
    await call('GET', '/oauth/github/repos');
  });

  test('the admin panel', async () => {
    for (const path of [
      '/admin/analytics',
      '/admin/sandbox-stats',
      '/admin/stats?days=7',
      '/admin/usage?days=7',
      '/admin/measurements?days=7',
      '/admin/users?limit=500',
      '/admin/spaces?limit=500',
      '/admin/roles',
      '/admin/role-invites',
      '/admin/hackatime?days=7',
      '/admin/logs',
      '/admin/space-types',
    ]) {
      await call('GET', path);
    }
    await call('POST', `/admin/moderation/spaces/${lockedSpace.id}/unlock`, {});
    await call('POST', `/admin/moderation/spaces/${lockedSpace.id}/lock`, { reason: 'Testing again' });
    await call('POST', '/admin/roles', { name: 'Contract role', permissions: ['stats.view'] });
  });

  test('every response the tests saw was checked against a schema', () => {
    assert.deepEqual(
      [...contract.undescribed].filter((label) => !label.startsWith('GET /cron/')),
      [],
    );
  });
});
