import { expect, test } from '@playwright/test';

const SPACE_URL = 'https://space.example/__spaces/enter?ticket=made-up-ticket';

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
  theme: 'light',
  club: null,
};

const stopped = (id, name) => ({
  id,
  name,
  type: 'code-server',
  status: 'stopped',
  running: false,
  access_url: null,
  is_favorite: false,
  needs_restart: false,
  created_at: '2026-12-01T10:00:00.000Z',
  last_opened_at: '2026-12-20T10:00:00.000Z',
});

const ok = (data = {}) => [200, { success: true, data }];
const refused = (status, message, extra = {}) => [status, { success: false, message, error: message, ...extra }];
const signedOut = refused(401, 'Invalid authorization token');

const fakeSite = async (context, { me = {} } = {}) => {
  const site = {
    me: { ...ME, ...me },
    spaces: [stopped(1, 'robot-arm'), stopped(2, 'chess-clock')],
    calls: [],
    signedIn: true,
    start: null,
    open: null,
    count: (call) => site.calls.filter((made) => made === call).length,
  };
  const running = (id, value) =>
    Object.assign(
      site.spaces.find((space) => space.id === id),
      value
        ? { running: true, status: 'running', access_url: 'https://space.example/' }
        : { running: false, status: 'stopped' },
    );
  site.run = (id) => running(id, true);

  const answer = async (call) => {
    if (!site.signedIn) return signedOut;
    if (call === 'GET /users/me') return ok(site.me);
    if (call === 'GET /spaces') return ok({ spaces: site.spaces });
    if (call === 'GET /spaces/types') return ok({ types: [], regions: [] });
    if (call === 'GET /users/limits') return ok({ spaces: 2, max_spaces: 10, storage_bytes: 0, max_storage_gb: 30 });
    if (call === 'POST /spaces/1/start') {
      const given = await site.start?.();
      if (given) return given;
      running(1, true);
      return ok({ spaceId: 1 });
    }
    if (call === 'POST /spaces/1/open') return (await site.open?.()) ?? ok({ url: SPACE_URL });
    return ok();
  };

  await context.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const call = `${request.method()} ${new URL(request.url()).pathname.replace('/api/v1', '')}`;
    site.calls.push(call);
    const given = await answer(call);
    if (given === 'offline') return route.abort().catch(() => {});
    const [status, body] = given;
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
  });
  await context.route('https://space.example/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>The space</title><h1>Inside the space</h1>',
    }),
  );
  await context.addInitScript(() => localStorage.setItem('spaces-signed-in-since', String(Date.now() - 1000)));
  return site;
};

const held = () => {
  let release;
  const waiting = new Promise((resolve) => (release = resolve));
  return { waiting, release };
};

const card = (page, name) => page.locator('.space-card').filter({ hasText: name });
const heading = (page, name) => page.getByRole('heading', { name, level: 1 });

const clickStart = async (page) => {
  await page.goto('/');
  const opened = page.waitForEvent('popup');
  await card(page, 'robot-arm').getByRole('button', { name: 'Start and open' }).click();
  return opened;
};

test('one click opens a tab that says what is happening, starts the space and goes to it', async ({
  page,
  context,
}) => {
  const site = await fakeSite(context);
  const { waiting, release } = held();
  site.start = () => waiting;
  const tab = await clickStart(page);

  await expect(heading(tab, 'Starting robot-arm')).toBeVisible();
  await expect(tab.getByText('That usually takes about 15 seconds.')).toBeVisible();
  await expect(tab.getByText('%')).toHaveCount(0);
  await expect(tab).toHaveURL('/open/1');
  await expect(tab).toHaveTitle('Starting robot-arm · Hack Club Spaces');
  expect(await tab.evaluate(() => window.opener)).toBeNull();
  await expect(card(page, 'robot-arm').getByRole('button', { name: 'starting…' })).toBeDisabled();

  release();
  await expect(tab.getByText('Inside the space')).toBeVisible();
  expect(tab.url()).toBe(SPACE_URL);
  expect(await tab.evaluate(() => window.opener)).toBeNull();
  expect(site.count('POST /spaces/1/start')).toBe(1);
  expect(site.count('POST /spaces/1/open')).toBe(1);
  expect(site.calls.indexOf('POST /spaces/1/start')).toBeLessThan(site.calls.indexOf('POST /spaces/1/open'));
});

test('the ticket is never in our own address, storage or console', async ({ page, context }) => {
  await fakeSite(context);
  const kept = [];
  await context.exposeBinding('noteKept', (source, ...values) => kept.push(values.join(' ')));
  await context.addInitScript(() => {
    const watch = (target, name) => {
      const real = target[name];
      target[name] = function (...values) {
        window['noteKept'](name, ...values.map(String));
        return real.apply(this, values);
      };
    };
    watch(Storage.prototype, 'setItem');
    watch(history, 'pushState');
    watch(history, 'replaceState');
  });
  context.on('console', (message) => kept.push(message.text()));
  context.on('page', (opened) => opened.on('framenavigated', (frame) => kept.push(`visited ${frame.url()}`)));

  const tab = await clickStart(page);
  await expect(tab.getByText('Inside the space')).toBeVisible();

  expect(kept).toContain('setItem spaces-start-request 1');
  expect(kept.filter((text) => text.includes('ticket'))).toEqual([`visited ${SPACE_URL}`]);
  expect(kept.filter((text) => text.startsWith('setItem') && text.includes('robot-arm'))).toEqual([]);
  expect(await page.evaluate(() => sessionStorage.getItem('spaces-start-request'))).toBeNull();
});

test('reloading the waiting page waits for the same start instead of starting again', async ({ page, context }) => {
  const site = await fakeSite(context);
  const { waiting } = held();
  site.start = () => waiting;
  const tab = await clickStart(page);
  await expect(heading(tab, 'Starting robot-arm')).toBeVisible();
  await expect.poll(() => site.count('POST /spaces/1/start')).toBe(1);

  site.spaces[0].status = 'starting';
  await tab.reload();
  await expect(heading(tab, 'robot-arm is already starting')).toBeVisible();
  site.run(1);
  await expect(tab.getByText('Inside the space')).toBeVisible();
  expect(site.count('POST /spaces/1/start')).toBe(1);
});

test('visiting the page without a click never starts a space by itself', async ({ page, context }) => {
  const site = await fakeSite(context);
  await page.goto('/open/1');
  await expect(heading(page, 'robot-arm is stopped')).toBeVisible();
  expect(site.count('POST /spaces/1/start')).toBe(0);

  await page.getByRole('button', { name: 'Start and open' }).click();
  await expect(page.getByText('Inside the space')).toBeVisible();
  expect(site.count('POST /spaces/1/start')).toBe(1);
});

test('looking at the dashboard and pointing at the button starts nothing', async ({ page, context }) => {
  const site = await fakeSite(context);
  await page.goto('/');
  const button = card(page, 'robot-arm').getByRole('button', { name: 'Start and open' });
  await button.hover();
  await button.focus();
  await page.waitForTimeout(300);
  expect(site.calls.filter((call) => call.startsWith('POST'))).toEqual([]);
});

test('a space that is already starting in another tab is waited for', async ({ page, context }) => {
  const site = await fakeSite(context);
  site.start = () => {
    site.spaces[0].status = 'starting';
    return refused(409, 'This space is already starting. Give it a moment.', { code: 'space_busy' });
  };
  const tab = await clickStart(page);
  await expect(heading(tab, 'robot-arm is already starting')).toBeVisible();
  site.run(1);
  await expect(tab.getByText('Inside the space')).toBeVisible();
});

test('a space that is still stopping starts once it has stopped', async ({ page, context }) => {
  const site = await fakeSite(context);
  await page.goto('/');
  await expect(card(page, 'robot-arm')).toBeVisible();
  site.spaces[0].status = 'stopping';
  const opened = page.waitForEvent('popup');
  await card(page, 'robot-arm').getByRole('button', { name: 'Start and open' }).click();
  const tab = await opened;
  await expect(heading(tab, 'robot-arm is stopping')).toBeVisible();
  expect(site.count('POST /spaces/1/start')).toBe(0);
  site.spaces[0].status = 'stopped';
  await expect(tab.getByText('Inside the space')).toBeVisible();
  expect(site.count('POST /spaces/1/start')).toBe(1);
});

test('the running limit is explained, and trying again works once there is room', async ({ page, context }) => {
  const site = await fakeSite(context);
  const message = 'You can only have one space running at a time. Please stop your other space first.';
  site.start = () => refused(409, message, { code: 'running_limit', reason: 'running_limit', can_stop: [2] });
  const tab = await clickStart(page);
  await expect(heading(tab, "Couldn't open robot-arm")).toBeVisible();
  await expect(tab.getByRole('alert')).toHaveText(message);

  site.start = null;
  await tab.getByRole('button', { name: 'Try again' }).click();
  await expect(tab.getByText('Inside the space')).toBeVisible();
});

test('when starting fails there is a way to try again and a way back', async ({ page, context }) => {
  const site = await fakeSite(context);
  site.start = () => refused(500, 'Failed to start space');
  const tab = await clickStart(page);
  await expect(tab.getByRole('alert')).toHaveText('Failed to start space');
  await expect(tab.getByRole('button', { name: 'Try again' })).toBeVisible();
  await tab.getByRole('button', { name: 'Back to your spaces' }).click();
  await expect(tab).toHaveURL('/');
  await expect(tab).toHaveTitle('Hack Club Spaces');
  await expect(card(tab, 'robot-arm').getByRole('button', { name: 'Start and open' })).toBeVisible();
});

test('losing the connection says so, and trying again picks up a start that went through', async ({
  page,
  context,
}) => {
  const site = await fakeSite(context);
  site.start = () => 'offline';
  const tab = await clickStart(page);
  await expect(tab.getByRole('alert')).toHaveText('Network error. Please try again.');
  site.run(1);
  await tab.getByRole('button', { name: 'Try again' }).click();
  await expect(tab.getByText('Inside the space')).toBeVisible();
  expect(site.count('POST /spaces/1/start')).toBe(1);
});

test('a locked space gives the reason and only a way back', async ({ page, context }) => {
  const site = await fakeSite(context);
  Object.assign(site.spaces[0], { locked: true, locked_reason: 'Mining', status: 'locked' });
  await page.goto('/open/1');
  await expect(page.getByRole('alert')).toContainText('Locked by Hack Club moderators: Mining. Contact Hack Club');
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Back to your spaces' })).toBeVisible();
  expect(site.count('POST /spaces/1/start')).toBe(0);
});

test('a space that is gone or belongs to someone else is not found', async ({ page, context }) => {
  await fakeSite(context);
  await page.goto('/open/99');
  await expect(heading(page, "Couldn't open this space")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await page.goto('/open/not-a-number');
  await expect(page).toHaveURL('/');
});

test('being suspended or signed out on the way leads to signing in, with a notice', async ({ page, context }) => {
  const site = await fakeSite(context);
  const { waiting, release } = held();
  site.start = () => waiting;
  const tab = await clickStart(page);
  await expect(heading(tab, 'Starting robot-arm')).toBeVisible();
  await expect(tab.getByRole('button', { name: 'Account menu' }).or(tab.getByText('ada')).first()).toBeAttached();
  site.signedIn = false;
  release(signedOut);
  await expect(tab.getByText('Your session ended. Sign in again.')).toBeVisible();
  await expect(heading(tab, 'Starting robot-arm')).toHaveCount(0);
});

test('someone who still has to verify is told before a tab opens', async ({ page, context }) => {
  const access = { ok: false, reason: 'needs_verification', verification_status: null, event: null };
  const site = await fakeSite(context, { me: { access } });
  await page.addInitScript(() => sessionStorage.setItem('spaces-access-popup-dismissed', '1'));
  await page.goto('/');
  await card(page, 'robot-arm').getByRole('button', { name: 'Start and open' }).click();
  await expect(page.getByRole('dialog', { name: 'Finish verifying with HCA' })).toBeVisible();
  expect(context.pages()).toHaveLength(1);
  expect(site.count('POST /spaces/1/start')).toBe(0);
});

test('losing access while it starts explains what to do', async ({ page, context }) => {
  const site = await fakeSite(context);
  site.start = () => {
    site.me.access = { ok: false, reason: 'needs_verification', verification_status: null, event: null };
    return refused(403, 'Verify your identity to start spaces.', { code: 'access_required' });
  };
  const tab = await clickStart(page);
  await expect(tab.getByRole('dialog', { name: 'Finish verifying with HCA' })).toBeVisible();
});

test('the Hackatime question comes first, and "Not now" goes on', async ({ page, context }) => {
  const site = await fakeSite(context, { me: { hackatime_needs_switch: true } });
  await page.goto('/');
  await card(page, 'robot-arm').getByRole('button', { name: 'Start and open' }).click();
  await expect(page.getByRole('dialog')).toContainText('Connect Hackatime');
  expect(context.pages()).toHaveLength(1);
  expect(site.count('POST /spaces/1/start')).toBe(0);

  const opened = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Not now' }).click();
  const tab = await opened;
  await expect(tab.getByText('Inside the space')).toBeVisible();
});

test('with popups blocked it happens in the same tab, and Back returns to the dashboard', async ({ page, context }) => {
  const site = await fakeSite(context);
  await page.addInitScript(() => (window.open = () => null));
  const { waiting, release } = held();
  site.start = () => waiting;
  await page.goto('/');
  await card(page, 'robot-arm').getByRole('button', { name: 'Start and open' }).click();
  await expect(heading(page, 'Starting robot-arm')).toBeVisible();
  await expect(page).toHaveURL('/open/1');
  release();
  await expect(page.getByText('Inside the space')).toBeVisible();
  await page.goBack();
  await expect(card(page, 'robot-arm')).toBeVisible();
  expect(site.count('POST /spaces/1/start')).toBe(1);
});

test('closing the new tab leaves the dashboard right', async ({ page, context }) => {
  const site = await fakeSite(context);
  const { waiting } = held();
  site.start = () => waiting;
  const tab = await clickStart(page);
  await expect(heading(tab, 'Starting robot-arm')).toBeVisible();
  await tab.close();
  site.spaces[0].status = 'starting';
  await expect(card(page, 'robot-arm').getByRole('button', { name: 'starting…' })).toBeDisabled();
  site.run(1);
  await expect(card(page, 'robot-arm').getByRole('button', { name: 'Open', exact: true })).toBeVisible({
    timeout: 8000,
  });
});

test('a space can still be started without opening it', async ({ page, context }) => {
  const site = await fakeSite(context);
  await page.goto('/');
  await page.getByRole('button', { name: 'More actions for robot-arm' }).click();
  await page.getByRole('menuitem', { name: 'Start without opening' }).click();
  await expect(card(page, 'robot-arm').getByRole('button', { name: 'Open', exact: true })).toBeVisible();
  expect(context.pages()).toHaveLength(1);
  expect(site.count('POST /spaces/1/start')).toBe(1);
  expect(site.count('POST /spaces/1/open')).toBe(0);

  await page.getByRole('button', { name: 'More actions for robot-arm' }).click();
  await expect(page.getByRole('menuitem', { name: 'Start without opening' })).toHaveCount(0);
});

test('a slow start says it is taking longer than usual', async ({ page, context }) => {
  const site = await fakeSite(context);
  const { waiting } = held();
  site.start = () => waiting;
  await page.clock.install();
  await page.goto('/open/1');
  await page.getByRole('button', { name: 'Start and open' }).click();
  await expect(heading(page, 'Starting robot-arm')).toBeVisible();
  await page.clock.runFor(17 * 1000);
  await expect(page.getByText("Taking longer than usual, but it's still going.")).toBeVisible();
});
