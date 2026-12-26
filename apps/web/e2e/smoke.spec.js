import { expect, test } from '@playwright/test';

const ME = {
  username: 'ada',
  email: 'ada@example.com',
  is_admin: false,
  is_superadmin: false,
  permissions: [],
  grantable_roles: [],
  viewing_as: null,
  has_hackatime_key: false,
  hackatime_available: false,
  hackatime_linked: false,
  hackatime_prompt: false,
  hackatime_needs_switch: false,
  hackclub_id: 'U123',
  hackclub_verification_status: 'verified_eligible',
  vscode_extensions: null,
  github_username: null,
  github_available: false,
  github_linked: false,
  github_reconnect: false,
};

const SPACE = {
  id: 1,
  name: 'robot-arm',
  type: 'code-server',
  status: 'stopped',
  running: false,
  is_favorite: false,
  locked: false,
  last_opened_at: null,
};

const fakeApi = async (page, { signedIn }) => {
  const calls = [];
  await page.route('**/api/v1/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    const path = pathname.replace('/api/v1', '');
    calls.push(`${route.request().method()} ${path}`);

    const json = (status, body) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

    if (!signedIn) return json(401, { success: false, message: 'Authorization token required' });
    if (path === '/users/me') return json(200, { success: true, data: ME });
    if (path === '/spaces') return json(200, { success: true, data: { spaces: [SPACE] } });
    if (path === '/users/limits') {
      return json(200, {
        success: true,
        data: { spaces: 1, max_spaces: 10, running: 0, max_running: 1, storage_bytes: 0, max_storage_gb: 30 },
      });
    }
    return json(200, { success: true, data: {} });
  });
  return calls;
};

test('a new visitor goes from the landing page to sign-up', async ({ page }) => {
  await fakeApi(page, { signedIn: false });

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Hack Club Spaces' })).toBeVisible();

  await page.getByRole('button', { name: 'Get started' }).click();
  await expect(page).toHaveURL(/\/signup$/);
  await expect(page.getByRole('heading', { name: 'Create a Spaces account' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with HCA' })).toBeVisible();
});

test('someone who signed in on this browser before goes from the landing page to sign-in', async ({ page }) => {
  await fakeApi(page, { signedIn: false });
  await page.addInitScript(() => localStorage.setItem('spaces-signed-in-before', '1'));

  await page.goto('/');
  await page.getByRole('button', { name: 'Get started' }).click();
  await expect(page).toHaveURL(/\/signin$/);
  await expect(page.getByRole('heading', { name: 'Sign in to Spaces' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with HCA' })).toBeVisible();
});

test('a signed-in person sees their spaces', async ({ page }) => {
  const calls = await fakeApi(page, { signedIn: true });

  await page.goto('/');
  await expect(page.getByText('robot-arm')).toBeVisible();
  await expect(page.getByRole('button', { name: 'New space' })).toBeVisible();
  expect(calls).toContain('GET /spaces');
});
