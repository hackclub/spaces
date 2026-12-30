import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

const LIMIT_KEY = 'api-ip:%';

describe('counting a request and finding who sent it', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;
  let baseUrl;

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ request, stop, baseUrl } = await api.startApi());
  });

  beforeEach(() => api.pg('rate_limits').delete());

  after(() => stop?.());

  const queriesDuring = async (work) => {
    const queries = [];
    const note = ({ sql }) => queries.push(sql);
    api.pg.on('query', note);
    try {
      return { result: await work(), queries };
    } finally {
      api.pg.off('query', note);
    }
  };

  const hits = async () => (await api.pg('rate_limits').where('key', 'like', LIMIT_KEY).first('hits'))?.hits;

  const useUpLimit = async () => {
    await request('GET', '/users/check-username?username=someone');
    await api.pg('rate_limits').where('key', 'like', LIMIT_KEY).update({ hits: 300 });
  };

  test('takes one query, so the handler starts after a single wait', async () => {
    const cookie = await api.signIn(await api.createUser());
    const { result, queries } = await queriesDuring(() => request('GET', '/users/sessions', { cookie }));

    assert.equal(result.status, 200);
    assert.equal(queries.length, 2);
    assert.match(queries[0], /rate_limits/);
    assert.match(queries[0], /token_hash/);
    assert.equal(await hits(), 1);
  });

  test('a request without a sign-in only counts', async () => {
    const { result, queries } = await queriesDuring(() => request('GET', '/users/me'));
    assert.equal(result.status, 401);
    assert.equal(queries.length, 1);
    assert.equal(await hits(), 1);
  });

  test('a sign-in that does not exist is counted and refused', async () => {
    const { result, queries } = await queriesDuring(() => request('GET', '/users/me', { cookie: 'auth_token=nope' }));
    assert.equal(result.status, 401);
    assert.equal(queries.length, 1);
    assert.equal(await hits(), 1);
  });

  test('a sign-in cookie that is not text is still counted', async () => {
    const cookie = `auth_token=${encodeURIComponent('j:{"a":1}')}`;
    const response = await fetch(`${baseUrl}/users/me`, { headers: { cookie } });
    assert.notEqual(response.status, 200);
    assert.equal(await hits(), 1);
  });

  test('two people asking at the same moment each get their own account', async () => {
    const people = await Promise.all(Array.from({ length: 8 }, () => api.createUser()));
    const cookies = await Promise.all(people.map((user) => api.signIn(user)));
    const answers = await Promise.all(cookies.map((cookie) => request('GET', '/users/me', { cookie })));
    assert.deepEqual(
      answers.map(({ body }) => body.data.username),
      people.map((user) => user.username),
    );
    assert.equal(await hits(), 8);
  });

  test('over the limit, nothing runs for anyone, signed in or not', async () => {
    const cookie = await api.signIn(await api.createUser());
    await useUpLimit();

    const { result, queries } = await queriesDuring(() =>
      request('PATCH', '/users/me', { cookie, body: { theme: 'dark' } }),
    );
    assert.equal(result.status, 429);
    assert.equal(queries.length, 1);
    assert.equal((await api.pg('users').where({ theme: 'dark' })).length, 0);
    assert.equal((await request('GET', '/users/me')).status, 429);
    assert.equal(await hits(), 302);
  });

  test('signing out takes effect on the very next request', async () => {
    const user = await api.createUser();
    const [laptop, phone] = [await api.signIn(user), await api.signIn(user)];
    assert.equal((await request('GET', '/users/me', { cookie: phone })).status, 200);
    await request('POST', '/users/sessions/sign-out-others', { cookie: laptop });
    assert.equal((await request('GET', '/users/me', { cookie: phone })).status, 401);
    await request('POST', '/users/signout', { cookie: laptop });
    assert.equal((await request('GET', '/users/me', { cookie: laptop })).status, 401);
  });

  test('a suspension takes effect on the very next request', async () => {
    const user = await api.createUser();
    const cookie = await api.signIn(user);
    assert.equal((await request('GET', '/users/me', { cookie })).status, 200);
    await api.pg('users').where({ id: user.id }).update({ suspended_at: new Date() });
    assert.equal((await request('GET', '/users/me', { cookie })).status, 401);
  });

  test('losing a role or superadmin access takes effect on the very next request', async () => {
    const helper = await api.createUser();
    await api.giveRole(helper, await api.createRole({ permissions: ['users.view'] }));
    const boss = await api.createUser({ is_superadmin: true });
    const [helperCookie, bossCookie] = [await api.signIn(helper), await api.signIn(boss)];
    assert.equal((await request('GET', '/admin/users', { cookie: helperCookie })).status, 200);
    assert.equal((await request('GET', '/admin/users', { cookie: bossCookie })).status, 200);

    await api.pg('user_roles').where({ user_id: helper.id }).delete();
    await api.pg('users').where({ id: boss.id }).update({ is_superadmin: false });
    assert.equal((await request('GET', '/admin/users', { cookie: helperCookie })).status, 403);
    assert.equal((await request('GET', '/admin/users', { cookie: bossCookie })).status, 403);
  });

  test('losing beta access takes effect on the very next request', async () => {
    const user = await api.createUser({ beta_access: true });
    const cookie = await api.signIn(user);
    const seesBeta = async () =>
      (await request('GET', '/spaces/types', { cookie })).body.data.types.some((type) => type.value === 'renpy');
    assert.equal(await seesBeta(), true);
    await api.pg('users').where({ id: user.id }).update({ beta_access: false });
    assert.equal(await seesBeta(), false);
  });

  test('when the count cannot be kept, people can still use the site and sessions are still checked', async () => {
    const cookie = await api.signIn(await api.createUser());
    await api.pg.raw('alter table rate_limits rename to rate_limits_away');
    try {
      assert.equal((await request('GET', '/users/me', { cookie })).status, 200);
      assert.equal((await request('GET', '/users/me', { cookie: 'auth_token=nope' })).status, 401);
      assert.equal((await request('GET', '/users/me')).status, 401);
    } finally {
      await api.pg.raw('alter table rate_limits_away rename to rate_limits');
    }
  });

  test('old counts are deleted by the regular clean-up, not while someone waits', async () => {
    const { deleteExpiredRateLimits } = await import('../../src/lib/http/rate-limit-store.js');
    await api.pg('rate_limits').insert([
      { key: 'old', hits: 1, reset_at: new Date(Date.now() - 1000) },
      { key: 'current', hits: 1, reset_at: new Date(Date.now() + 60 * 1000) },
    ]);
    const { queries } = await queriesDuring(() => request('GET', '/users/me'));
    assert.ok(queries.every((sql) => !/^\s*delete/i.test(sql)));

    await deleteExpiredRateLimits();
    const keys = await api.pg('rate_limits').orderBy('key').pluck('key');
    assert.deepEqual(
      keys.filter((key) => !key.startsWith('api-ip:')),
      ['current'],
    );
  });
});
