import { expect, test } from '@playwright/test';

const ME = {
  username: 'ada',
  username_state: 'locked',
  email: 'ada@example.com',
  access: { ok: true, via: 'hackclub' },
  is_admin: false,
  is_superadmin: false,
  permissions: [],
  grantable_roles: [],
  viewing_as: null,
  hackatime_prompt: false,
  hackatime_needs_switch: false,
  hackclub_id: 'U123',
  hackclub_verification_status: 'verified_eligible',
  github_available: true,
  github_linked: true,
  github_username: 'ada',
  theme: 'light',
  club: null,
};

const repo = (name) => ({ name, private: false, description: '', pushed_at: '2026-12-20T10:00:00.000Z' });

const openDashboard = async (page) => {
  const site = { repos: [repo('ada/robot-arm')], created: [] };
  const answers = {
    'GET /users/me': () => ME,
    'GET /spaces': () => ({ spaces: [] }),
    'GET /spaces/types': () => ({ types: [], regions: [] }),
    'GET /users/limits': () => ({ spaces: 0, max_spaces: 10, storage_bytes: 0, max_storage_gb: 30 }),
    'GET /oauth/github/repos': () => site.repos,
  };
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const call = `${request.method()} ${new URL(request.url()).pathname.replace('/api/v1', '')}`;
    if (request.method() === 'POST') site.created.push([call, request.postDataJSON()]);
    const data = answers[call]?.() ?? {};
    if (data === 'broken') return route.fulfill({ status: 500, json: { success: false, message: 'Broken' } });
    await route.fulfill({ json: { success: true, data } });
  });
  site.answers = answers;
  await page.goto('/');
  return site;
};

const openDialog = async (page) => {
  await page.getByRole('button', { name: 'New space' }).click();
  return page.getByLabel(/Start from a GitHub repo/);
};

const createButton = (page) => page.getByRole('button', { name: /^Create .* space$/ });
const suggestions = (page) => page.getByRole('listbox', { name: 'Your GitHub repos' });

for (const text of ['https://github.com/grace/compiler-1', 'grace/compiler-1', 'compiler']) {
  test(`nothing pops up for "${text}", which matches no suggestion`, async ({ page }) => {
    await openDashboard(page);
    const box = await openDialog(page);
    await box.click();
    await expect(suggestions(page)).toBeVisible();
    await box.fill(text);
    await expect(suggestions(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /your repos/ })).toHaveCount(0);
    await box.fill('robot');
    await expect(suggestions(page).getByRole('option')).toHaveCount(1);
  });
}

test('nothing pops up for someone without repos', async ({ page }) => {
  const site = await openDashboard(page);
  site.repos = [];
  const loaded = page.waitForResponse((response) => response.url().endsWith('/oauth/github/repos'));
  const box = await openDialog(page);
  await box.click();
  await loaded;
  await expect(suggestions(page)).toHaveCount(0);
});

test('a link we did not suggest is sent as it is', async ({ page }) => {
  const site = await openDashboard(page);
  const box = await openDialog(page);
  await box.fill('https://github.com/grace/compiler-1');
  await createButton(page).click();
  await expect
    .poll(() => site.created.find(([call]) => /POST \/spaces/.test(call))?.[1])
    .toMatchObject({ repo: 'https://github.com/grace/compiler-1' });
});

test('text that is no repo gets an error after pressing Create', async ({ page }) => {
  const message = 'Use a GitHub repo link like https://github.com/you/project';
  await openDashboard(page);
  await page.route('**/api/v1/spaces', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 400, json: { success: false, message, error: message } })
      : route.fallback(),
  );
  const box = await openDialog(page);
  await box.fill('compiler');
  await page.getByLabel(/^Name/).fill('my-compiler');
  await expect(page.getByText(message)).toHaveCount(0);
  await createButton(page).click();
  await expect(page.getByText(message)).toBeVisible();
});

test('a repo made since the last time shows up when the window opens again', async ({ page }) => {
  const site = await openDashboard(page);
  let box = await openDialog(page);
  await box.click();
  await expect(suggestions(page).getByRole('option')).toHaveCount(1);
  await box.press('Escape');
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  site.repos = [repo('ada/new-fork'), ...site.repos];
  box = await openDialog(page);
  await box.click();
  await expect(suggestions(page).getByRole('option', { name: /new-fork/ })).toBeVisible();
});

test('repos stay suggested when loading them again fails', async ({ page }) => {
  const site = await openDashboard(page);
  let box = await openDialog(page);
  await box.click();
  await expect(suggestions(page).getByRole('option')).toHaveCount(1);
  await box.press('Escape');
  await page.getByRole('button', { name: 'Close' }).click();

  site.answers['GET /oauth/github/repos'] = () => 'broken';
  const failed = page.waitForResponse((response) => response.url().endsWith('/oauth/github/repos'));
  box = await openDialog(page);
  await failed;
  await box.click();
  await expect(suggestions(page).getByRole('option', { name: /robot-arm/ })).toBeVisible();
});
