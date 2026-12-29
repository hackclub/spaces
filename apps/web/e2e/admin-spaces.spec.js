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

const openSpaces = async (page, { failing = [] } = {}) => {
  let spaces = [...SPACES];
  const deleted = [];
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    const json = (status, body) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

    if (path === '/users/me') return json(200, { success: true, data: ME });
    if (path === '/admin/spaces') return json(200, { success: true, data: spaces, next_cursor: null });
    if (path === '/admin/users') return json(200, { success: true, data: [], next_cursor: null });
    if (route.request().method() === 'DELETE' && path.startsWith('/admin/spaces/')) {
      const id = Number(path.split('/').at(-1));
      if (failing.includes(id)) return json(502, { success: false, message: 'Failed to delete space' });
      deleted.push(id);
      spaces = spaces.filter((row) => row.id !== id);
      return json(200, { success: true, message: 'Space deleted successfully' });
    }
    return json(404, { success: false, message: 'Not found' });
  });
  await page.goto('/admin/spaces');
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
