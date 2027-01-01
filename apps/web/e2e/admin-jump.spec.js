import { expect, test } from '@playwright/test';
import { openAdminPanel, person, space, staffWith } from './support/admin.js';

const FERN = person(12, 'fern');
const GRACE = person(7, 'grace');
const ROBOT = space(12, 'robot-arm', GRACE);

const RESULTS = [
  { kind: 'person', user: FERN },
  { kind: 'space', space: ROBOT },
];
const search = {
  'GET /admin/search': ({ params }) => ({ success: true, data: params.get('q').includes('12') ? RESULTS : [] }),
};

const results = (page) => page.getByRole('listbox', { name: 'People and spaces' }).getByRole('option');
const field = (page) => page.getByRole('combobox', { name: 'Go to a person or space' });

test('the field finds people and spaces from any tab, with the keyboard only', async ({ page }) => {
  await openAdminPanel(page, '/admin/logs', { answers: search });
  await field(page).fill('#12');
  const options = results(page);
  await expect(options).toHaveText([/fern #12.*fern@example\.com.*Person/s, /robot-arm #12.*grace.*Space/s]);
  await expect(field(page)).toHaveAttribute('aria-expanded', 'true');

  await field(page).press('ArrowDown');
  await field(page).press('ArrowDown');
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(field(page)).toHaveAttribute('aria-activedescendant', await options.nth(1).getAttribute('id'));
  await field(page).press('Enter');

  const spaceWindow = page.getByRole('dialog', { name: 'robot-arm #12' });
  await expect(spaceWindow).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/logs$/);
  await page.keyboard.press('Escape');
  await expect(spaceWindow).toHaveCount(0);
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue('');
  await expect(options).toHaveCount(0);
});

test('Enter opens the top result, and clicking one works too', async ({ page }) => {
  await openAdminPanel(page, '/admin/events', { answers: search });
  await field(page).fill('12');
  await field(page).press('Enter');
  const manage = page.getByRole('dialog', { name: 'fern' });
  await expect(manage.getByText('fern@example.com · ID 12')).toBeVisible();
  await page.keyboard.press('Escape');

  await field(page).fill('12');
  await results(page).filter({ hasText: 'robot-arm' }).click();
  await expect(page.getByRole('dialog', { name: 'robot-arm #12' })).toBeVisible();
});

test('nothing found shows no list, and an error only after Enter', async ({ page }) => {
  const { callsTo } = await openAdminPanel(page, '/admin', { answers: search });
  await field(page).fill('nobody');
  await expect.poll(() => callsTo('GET /admin/search').length).toBe(1);
  await expect(results(page)).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await field(page).press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Nothing found.');
  await field(page).pressSequentially('x');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('staff who cannot moderate get the spaces list searched to that space', async ({ page }) => {
  const { callsTo } = await openAdminPanel(page, '/admin', {
    me: staffWith('spaces.view', 'stats.view'),
    spaces: [ROBOT],
    answers: { 'GET /admin/search': () => ({ success: true, data: [RESULTS[1]] }) },
  });
  await field(page).fill('12');
  await field(page).press('Enter');
  await expect(page.getByLabel('Search spaces')).toHaveValue('space-12');
  await expect(page).toHaveURL(/\/admin\/spaces\?q=space-12$/);
  await expect(page.getByRole('row', { name: /robot-arm/ })).toBeVisible();
  await expect.poll(() => callsTo('GET /admin/spaces').at(-1).params.search).toBe('space-12');
});

test('staff who can see neither people nor spaces do not get the field', async ({ page }) => {
  await openAdminPanel(page, '/admin', { me: staffWith('stats.view') });
  await expect(page.getByRole('button', { name: 'Analytics' })).toBeVisible();
  await expect(field(page)).toHaveCount(0);
});
