import { expect, test } from '@playwright/test';

const ME = {
  username: 'ada',
  username_state: 'locked',
  email: 'ada@example.com',
  access: { ok: true, via: 'hackclub' },
  is_admin: true,
  is_superadmin: false,
  permissions: [],
  grantable_roles: [],
  viewing_as: null,
  hackatime_prompt: false,
  hackatime_needs_switch: false,
  hackclub_id: 'U123',
  hackclub_verification_status: 'verified_eligible',
  theme: 'light',
  club: { name: 'robots', display_name: 'Robots', role: 'member' },
};

const space = (id, name) => ({
  id,
  name,
  type: 'code-server',
  status: 'stopped',
  running: false,
  is_favorite: false,
  created_at: '2026-12-01T10:00:00.000Z',
  last_opened_at: '2026-12-20T10:00:00.000Z',
});

const SPACES = [space(1, 'robot-arm'), space(2, 'chess-clock'), space(3, 'tiny-synth')];

const DAY = 24 * 60 * 60 * 1000;

const signedInSince = (page, age = DAY) =>
  page.addInitScript((since) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('spaces-signed-in-before', '1');
    localStorage.setItem('spaces-signed-in-since', String(since));
  }, Date.now() - age);

const fakeApi = async (page) => {
  const calls = [];
  const waiting = new Map();
  const answers = {
    '/users/me': [200, { success: true, data: ME }],
    '/spaces': [200, { success: true, data: { spaces: SPACES } }],
    '/spaces/types': [200, { success: true, data: { types: [], regions: [] } }],
    '/users/limits': [
      200,
      { success: true, data: { spaces: 3, max_spaces: 10, storage_bytes: 0, max_storage_gb: 30 } },
    ],
  };
  const held = new Set();

  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    calls.push(path);
    const answer = answers[path] ?? [200, { success: true, data: {} }];
    if (held.delete(path)) await new Promise((resolve) => waiting.set(path, resolve));
    if (answer === 'offline') return route.abort().catch(() => {});
    const [status, body] = answer;
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
  });

  return {
    calls,
    answers,
    hold: (...paths) => paths.forEach((path) => held.add(path)),
    release: async (path) => {
      await expect.poll(() => waiting.has(path)).toBe(true);
      waiting.get(path)();
      waiting.delete(path);
    },
  };
};

const signedOut = [401, { success: false, message: 'Invalid authorization token' }];

const header = (page) => page.getByRole('banner');
const status = (page) => page.getByText('Loading your spaces');
const boxes = (page, selector) =>
  page
    .locator(selector)
    .evaluateAll((nodes) => nodes.map((node) => Object.values(node.getBoundingClientRect().toJSON()).slice(0, 4)));

test('someone signed in sees the dashboard shape, and its data is asked for along with the account', async ({
  page,
}) => {
  const api = await fakeApi(page);
  api.hold('/users/me', '/spaces');
  await signedInSince(page);

  await page.goto('/');
  await expect(header(page)).toBeVisible();
  await expect(status(page)).toBeAttached();
  await expect(page.locator('.space-card')).toHaveCount(3);
  await expect.poll(() => api.calls).toEqual(expect.arrayContaining(['/spaces', '/spaces/types', '/users/limits']));

  await api.release('/spaces');
  await expect(page.getByRole('heading', { name: 'robot-arm' })).toBeVisible();
  await expect(status(page)).toHaveCount(0);

  await api.release('/users/me');
  await expect(page.getByRole('link', { name: 'Admin' })).toBeVisible();
  expect(api.calls.filter((path) => path === '/spaces')).toHaveLength(1);
});

for (const [name, width] of [
  ['a laptop', 1280],
  ['a phone', 390],
]) {
  test(`nothing moves on ${name} when the real spaces arrive`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    const api = await fakeApi(page);
    api.hold('/users/me', '/spaces', '/users/limits');
    await signedInSince(page);

    await page.goto('/');
    await expect(status(page)).toBeAttached();
    const parts = '.app-header, .account-avatar, .search-input, .filter-select, .view-switcher, .space-card';
    const before = await boxes(page, parts);

    await api.release('/users/limits');
    await api.release('/spaces');
    await api.release('/users/me');
    await expect(page.getByRole('heading', { name: 'robot-arm' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Account menu for ada' })).toBeVisible();
    await expect(page.getByText('3 of 10 spaces')).toBeVisible();
    const after = await boxes(page, parts);

    expect(after).toHaveLength(before.length);
    after.forEach((box, index) =>
      box.forEach((value, side) => expect(Math.abs(value - before[index][side])).toBeLessThan(2)),
    );
  });
}

test('someone who never signed in here only ever sees the landing page', async ({ page }) => {
  const api = await fakeApi(page);
  api.answers['/users/me'] = signedOut;
  api.hold('/users/me');

  await page.goto('/');
  await expect.poll(() => api.calls).toEqual(['/users/me']);
  await expect(header(page)).toHaveCount(0);
  await expect(page.locator('.space-card')).toHaveCount(0);

  await api.release('/users/me');
  await expect(page.getByRole('button', { name: 'Get started' })).toBeVisible();
  expect(api.calls).toEqual(['/users/me']);
});

test('someone whose week-long sign-in ran out does not see the dashboard shape', async ({ page }) => {
  const api = await fakeApi(page);
  api.answers['/users/me'] = signedOut;
  api.hold('/users/me');
  await signedInSince(page, 8 * DAY);

  await page.goto('/');
  await expect.poll(() => api.calls).toEqual(['/users/me']);
  await expect(header(page)).toHaveCount(0);
  await api.release('/users/me');
  await expect(page.getByRole('button', { name: 'Get started' })).toBeVisible();
});

test('a sign-in that ended elsewhere leads to the landing page without a false notice, and only once', async ({
  page,
}) => {
  const api = await fakeApi(page);
  for (const path of Object.keys(api.answers)) api.answers[path] = signedOut;
  api.hold('/users/me');
  await signedInSince(page);

  await page.goto('/');
  await expect(status(page)).toBeAttached();
  await expect.poll(() => api.calls.length).toBe(4);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await api.release('/users/me');
  await expect(page.getByRole('button', { name: 'Get started' })).toBeVisible();
  await expect(page.getByText('Your session ended')).toHaveCount(0);

  api.calls.length = 0;
  api.hold('/users/me');
  await page.reload();
  await expect.poll(() => api.calls).toEqual(['/users/me']);
  await expect(header(page)).toHaveCount(0);
  await api.release('/users/me');
  await expect(page.getByRole('button', { name: 'Get started' })).toBeVisible();
});

test('a late answer from before signing in does not end the new session', async ({ page }) => {
  const api = await fakeApi(page);
  const works = { ...api.answers };
  for (const path of Object.keys(api.answers)) api.answers[path] = signedOut;
  api.hold('/spaces/types');
  await signedInSince(page);

  await page.goto('/');
  await page.getByRole('button', { name: 'Get started' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to Spaces' })).toBeVisible();

  Object.assign(api.answers, works);
  api.answers['/users/send'] = [200, { success: true, data: { email: 'ada@example.com' } }];
  api.answers['/users/login'] = [200, { success: true, data: {} }];
  await page.getByLabel('Email or username').fill('ada@example.com');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('Code').fill('123456');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'robot-arm' })).toBeVisible();

  await api.release('/spaces/types');
  await page.waitForTimeout(300);
  await expect(page.getByRole('heading', { name: 'robot-arm' })).toBeVisible();
  await expect(page.getByText('Your session ended')).toHaveCount(0);
});

test('a session that ends while the dashboard is open still says so', async ({ page }) => {
  const api = await fakeApi(page);
  await signedInSince(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'robot-arm' })).toBeVisible();

  for (const path of Object.keys(api.answers)) api.answers[path] = signedOut;
  await page.getByRole('button', { name: 'Refresh spaces' }).click();
  await expect(page.getByText('Your session ended. Sign in again.')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('spaces-signed-in-since'))).toBeNull();
});

test('the dashboard shape also shows right after signing in with Hack Club', async ({ page }) => {
  const api = await fakeApi(page);
  api.hold('/users/me');

  await page.goto('/#oauth_success=true');
  await expect(header(page)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'robot-arm' })).toBeVisible();
  await api.release('/users/me');
  await expect(page.getByRole('button', { name: 'Account menu for ada' })).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
});

test('coming back from connecting Hackatime goes to settings without a dashboard flash', async ({ page }) => {
  const api = await fakeApi(page);
  api.hold('/users/me');
  await signedInSince(page);

  await page.goto('/#hackatime=connected');
  await expect.poll(() => api.calls).toEqual(['/users/me']);
  await expect(header(page)).toHaveCount(0);
  await api.release('/users/me');
  await expect(page).toHaveURL(/\/settings/);
});

test('when the account cannot be reached, there is a way to try again instead of the landing page', async ({
  page,
}) => {
  const api = await fakeApi(page);
  const works = { ...api.answers };
  for (const path of Object.keys(api.answers)) api.answers[path] = 'offline';
  await signedInSince(page);

  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText("Couldn't load your spaces.");
  await expect(page.getByRole('button', { name: 'Get started' })).toHaveCount(0);

  Object.assign(api.answers, works);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'robot-arm' })).toBeVisible();
});

test('when only the spaces fail to load, the dashboard says so and tries again', async ({ page }) => {
  const api = await fakeApi(page);
  const works = api.answers['/spaces'];
  api.answers['/spaces'] = [500, { success: false, message: 'Something went wrong.' }];
  await signedInSince(page);

  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText("Couldn't load your spaces.");
  await expect(page.getByText('No spaces yet')).toHaveCount(0);

  api.answers['/spaces'] = works;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'robot-arm' })).toBeVisible();
});

test('nothing about the account or its spaces is kept in the browser', async ({ page }) => {
  await fakeApi(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'robot-arm' })).toBeVisible();

  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(stored).not.toMatch(/robot-arm|chess-clock|ada|robots/);
  expect(await page.evaluate(() => Object.keys(localStorage).sort())).toEqual([
    'spaces-signed-in-before',
    'spaces-signed-in-since',
  ]);

  await page.getByRole('button', { name: 'Account menu for ada' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Get started' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('spaces-signed-in-since'))).toBeNull();
});
