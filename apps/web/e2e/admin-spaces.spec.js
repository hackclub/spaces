import { expect, test } from '@playwright/test';

const ME = {
  username: 'ada',
  email: 'ada@example.com',
  is_admin: true,
  is_superadmin: true,
  permissions: [],
  grantable_roles: [],
  viewing_as: null,
  hackatime_prompt: false,
  hackclub_id: 'U123',
  hackclub_verification_status: 'verified_eligible',
};

const space = (id, name, type, username, fields = {}) => ({
  id,
  name,
  type,
  sandbox_name: `space-${id}`,
  running: false,
  started_at: null,
  last_opened_at: null,
  created_at: '2026-12-01T10:00:00.000Z',
  is_favorite: false,
  locked_at: null,
  locked_reason: null,
  hackatime_excluded: false,
  user_id: id,
  username,
  email: `${username}@example.com`,
  ...fields,
});

const SPACES = [
  space(3, 'robot-arm', 'code-server', 'fern'),
  space(2, 'chess-board', 'kicad', 'grace'),
  space(1, 'platformer', 'godot', 'linus'),
];

const listOf = (rows, params, types) => {
  const search = params.get('search') ?? '';
  const matching = rows.filter(
    (row) => JSON.stringify(row).includes(search) && [null, row.type].includes(params.get('type')),
  );
  return {
    success: true,
    data: matching,
    next_cursor: null,
    summary: { matching: matching.length, total: rows.length, ...types },
  };
};

const openAdmin = async (page, path, { failing = [], list = async () => {} } = {}) => {
  let spaces = [...SPACES];
  const deleted = [];
  const lists = [];
  await page.route('**/api/v1/**', async (route) => {
    const { pathname, searchParams } = new URL(route.request().url());
    const path = pathname.replace('/api/v1', '');
    const json = (status, body) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

    if (path === '/users/me') return json(200, { success: true, data: ME });
    if (path === '/admin/spaces' || path === '/admin/users') {
      lists.push(`${path}?${searchParams}`);
      if (await list(searchParams, lists.length)) return json(500, { success: false, message: 'The list is broken.' });
      return path === '/admin/users'
        ? json(200, listOf([], searchParams, { roles: [] }))
        : json(200, listOf(spaces, searchParams, { types: ['code-server', 'godot', 'kicad'] }));
    }
    if (route.request().method() === 'DELETE' && path.startsWith('/admin/spaces/')) {
      const id = Number(path.split('/').at(-1));
      if (failing.includes(id)) return json(502, { success: false, message: 'Failed to delete space' });
      deleted.push(id);
      spaces = spaces.filter((row) => row.id !== id);
      return json(200, { success: true, message: 'Space deleted successfully' });
    }
    return json(404, { success: false, message: 'Not found' });
  });
  await page.goto(path);
  return { deleted, lists };
};

const openSpaces = async (page, options) => {
  const { deleted } = await openAdmin(page, '/admin/spaces', options);
  await expect(page.getByRole('row', { name: /robot-arm/ })).toBeVisible();
  return deleted;
};

const selectAll = (page) => page.getByLabel('Select all shown spaces').check();
const deleteSelected = (page) => page.getByRole('button', { name: /^Delete selected/ });

test('changing the search or a filter deselects the spaces it hides', async ({ page }) => {
  await openSpaces(page);
  await selectAll(page);
  await expect(deleteSelected(page)).toHaveText('Delete selected (3)');

  await page.getByLabel('Search spaces').fill('chess');
  await expect(deleteSelected(page)).toHaveText('Delete selected (1)');

  await page.getByLabel('Search spaces').fill('');
  await expect(page.getByRole('row', { name: /robot-arm/ })).toBeVisible();
  await expect(deleteSelected(page)).toHaveText('Delete selected (1)');

  await page.getByRole('combobox', { name: 'Type' }).selectOption('godot');
  await expect(page.getByRole('row', { name: /platformer/ })).toBeVisible();
  await expect(deleteSelected(page)).toHaveCount(0);
});

test('looking up a web address deselects everything', async ({ page }) => {
  await openSpaces(page);
  await selectAll(page);
  await page.getByLabel('Search spaces').fill('https://sb-7f3k2m9qxw41.vercel.run');
  await expect(deleteSelected(page)).toHaveCount(0);
});

test('the confirm window names every space and owner, and only those are deleted', async ({ page }) => {
  const deleted = await openSpaces(page);
  await page.getByLabel('Select space #3').check();
  await page.getByLabel('Select space #1').check();
  await deleteSelected(page).click();

  const dialog = page.getByRole('dialog', { name: 'Delete 2 spaces?' });
  await expect(dialog.getByRole('listitem')).toHaveText([/robot-arm.*#3.*fern/s, /platformer.*#1.*linus/s]);
  await dialog.getByRole('button', { name: 'Delete 2 spaces' }).click();

  await expect(page.getByText('Deleted 2 spaces.')).toBeVisible();
  await expect(page.getByRole('row', { name: /robot-arm/ })).toHaveCount(0);
  expect(deleted).toEqual([3, 1]);
});

test("spaces that couldn't be deleted stay selected", async ({ page }) => {
  await openSpaces(page, { failing: [2] });
  await selectAll(page);
  await deleteSelected(page).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete 3 spaces' }).click();

  await expect(page.getByText("Couldn't delete #2: Failed to delete space. It's still selected.")).toBeVisible();
  await expect(deleteSelected(page)).toHaveText('Delete selected (1)');
  await expect(page.getByLabel('Select space #2')).toBeChecked();
});

test('the lists are only loaded by the tabs that show them', async ({ page }) => {
  const { lists } = await openAdmin(page, '/admin');
  await expect(page.getByRole('button', { name: 'Analytics' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(lists).toEqual([]);

  await page.getByRole('button', { name: 'Users', exact: true }).click();
  await expect(page.getByText('Nobody matches.')).toBeVisible();
  expect(lists).toEqual(['/admin/users?sort=newest&limit=100&summary=true']);

  await page.getByRole('button', { name: 'Spaces', exact: true }).click();
  await expect(page.getByRole('row', { name: /robot-arm/ })).toBeVisible();
  await expect(page.getByText('3 of 3')).toBeVisible();
  expect(lists).toHaveLength(2);
});

test('nothing can be deleted while a changed search is still loading', async ({ page }) => {
  let release;
  const released = new Promise((resolve) => (release = resolve));
  await openSpaces(page, { list: async (params) => void (params.has('search') && (await released)) });
  await selectAll(page);
  await page.getByLabel('Search spaces').fill('chess');
  await expect(page.getByText('Searching…')).toBeVisible();
  await expect(deleteSelected(page)).toBeDisabled();
  release();
  await expect(deleteSelected(page)).toHaveText('Delete selected (1)');
  await expect(deleteSelected(page)).toBeEnabled();
});

test('a list that fails to load says so and can be tried again', async ({ page }) => {
  await openAdmin(page, '/admin/spaces', { list: async (params, count) => count === 1 });
  await expect(page.getByRole('alert')).toContainText('The list is broken.');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('row', { name: /robot-arm/ })).toBeVisible();
  await page.getByLabel('Search spaces').fill('nothing-like-this');
  await expect(page.getByText('No spaces match.')).toBeVisible();
  await expect(page.getByText('0 of 3')).toBeVisible();
});
