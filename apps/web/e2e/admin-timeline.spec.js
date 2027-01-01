import { expect, test } from '@playwright/test';
import { openAdminPanel, person, space, staffWith } from './support/admin.js';

const FERN = person(12, 'fern');
const ROBOT = space(7, 'robot-arm', FERN);
const TIMELINE = '/admin/users/12/timeline';
const NOTES = 'GET /admin/users/12/notes';

const robot = { id: 7, name: 'robot-arm', type: 'code-server', exists: true };
const maze = { id: 5, name: 'maze', type: 'godot', exists: false };

const FIRST = [
  { key: 'hackatime-20261203', kind: 'hackatime', at: '2026-12-03T23:59:59.999Z', day: '2026-12-03', seconds: 4800 },
  {
    key: 'action-3',
    kind: 'action',
    at: '2026-12-03T12:00:00.000Z',
    action: 'space.lock',
    actor: 'grace',
    details: { type: 'godot', name: 'maze', was_running: true },
    reason: 'Mining <b>again</b>',
    space: maze,
  },
  {
    key: 'run-2',
    kind: 'run',
    at: '2026-12-02T10:00:00.000Z',
    stopped_at: '2026-12-02T12:10:00.000Z',
    stop_reason: 'idle',
    space: robot,
  },
];
const REST = [
  { key: 'sign_in-1', kind: 'sign_in', at: '2026-12-01T10:00:00.000Z', method: 'hackclub' },
  { key: 'account-12', kind: 'account', at: '2026-12-01T10:00:00.000Z' },
];

const answers = {
  [NOTES]: () => ({ success: true, data: [] }),
  [`GET ${TIMELINE}`]: ({ params }) =>
    params.get('cursor')
      ? { success: true, data: REST, next_cursor: null }
      : { success: true, data: FIRST, next_cursor: 'older' },
};

const openTimeline = async (page, options = {}) => {
  const panel = await openAdminPanel(page, '/admin/users', { users: [FERN], spaces: [ROBOT], answers, ...options });
  await page.getByRole('button', { name: 'Manage' }).click();
  const manager = page.getByRole('dialog', { name: 'fern' });
  await manager.getByRole('tab', { name: 'Timeline' }).click();
  return { ...panel, manager };
};

test.use({ timezoneId: 'UTC', locale: 'en-US' });

test('the timeline is grouped by day, and Show more adds the older part', async ({ page }) => {
  const { manager, callsTo } = await openTimeline(page);
  await expect(manager.getByRole('heading', { level: 3 })).toHaveText([
    'Thursday, December 3, 2026',
    'Wednesday, December 2, 2026',
  ]);
  const lines = manager.getByRole('listitem');
  await expect(lines).toHaveCount(3);
  await expect(lines.nth(0)).toHaveText('1 h 20 min on Hackatime');
  await expect(lines.nth(1)).toContainText('Locked space maze #5 by grace');
  await expect(lines.nth(1)).toContainText('was running');
  await expect(lines.nth(1)).toContainText('Reason: Mining <b>again</b>');
  await expect(lines.nth(2)).toContainText('Ran robot-arm #7 for 2 h 10 min');
  await expect(lines.nth(2)).toContainText('Stopped because nobody was using it');

  await manager.getByRole('button', { name: 'Show more' }).click();
  await expect(lines).toHaveCount(5);
  await expect(lines.nth(3)).toContainText('Signed in with Hack Club');
  await expect(lines.nth(4)).toContainText('Created their account');
  await expect(manager.getByRole('button', { name: 'Show more' })).toHaveCount(0);
  expect(callsTo(`GET ${TIMELINE}`).map(({ params }) => params)).toEqual([
    { tz: 'UTC' },
    { tz: 'UTC', cursor: 'older' },
  ]);
});

test('the name of a space that still exists opens its window on top, and closing it refreshes', async ({ page }) => {
  const { manager, callsTo } = await openTimeline(page);
  await expect(manager.getByRole('button', { name: 'maze #5' })).toHaveCount(0);
  await manager.getByRole('button', { name: 'robot-arm #7' }).click();
  const moderation = page.getByRole('dialog', { name: 'robot-arm #7' });
  await expect(moderation).toBeVisible();
  expect(callsTo('GET /admin/spaces').at(-1).params).toEqual({ ids: '7' });

  await page.keyboard.press('Escape');
  await expect(moderation).toHaveCount(0);
  await expect(manager).toBeVisible();
  await expect(manager.getByRole('button', { name: 'robot-arm #7' })).toBeFocused();
  await expect.poll(() => callsTo(`GET ${TIMELINE}`).length).toBe(2);
  await expect.poll(() => callsTo(NOTES).length).toBe(3);
});

test('a space that is gone by now says so', async ({ page }) => {
  const { manager } = await openTimeline(page, { spaces: [] });
  await manager.getByRole('button', { name: 'robot-arm #7' }).click();
  await expect(manager.getByRole('alert')).toHaveText('That space was deleted.');
});

test('staff who cannot moderate see the names without links', async ({ page }) => {
  const { manager } = await openTimeline(page, { me: staffWith('users.view', 'spaces.view', 'logs.view') });
  await expect(manager.getByText('robot-arm #7')).toBeVisible();
  await expect(manager.getByRole('button', { name: 'robot-arm #7' })).toHaveCount(0);
});

test('a timeline that fails to load can be tried again', async ({ page }) => {
  let tries = 0;
  const flaky = (request) => {
    tries += 1;
    return tries === 1 ? { status: 500, success: false, message: 'It broke.' } : answers[`GET ${TIMELINE}`](request);
  };
  const { manager } = await openTimeline(page, { answers: { ...answers, [`GET ${TIMELINE}`]: flaky } });
  await expect(manager.getByRole('alert')).toHaveText('It broke.');
  await manager.getByRole('button', { name: 'Try again' }).click();
  await expect(manager.getByRole('listitem')).toHaveCount(3);
  await expect(manager.getByRole('alert')).toHaveCount(0);
});
