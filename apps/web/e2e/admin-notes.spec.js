import { expect, test } from '@playwright/test';
import { openAdminPanel, person, space, staffWith } from './support/admin.js';

const FERN = person(12, 'fern');
const ROBOT = space(7, 'robot-arm', FERN);
const NOTES = '/admin/users/12/notes';

const note = (id, text, fields = {}) => ({
  id,
  text,
  created_at: '2026-12-20T15:30:00.000Z',
  author: 'grace',
  space: null,
  can_delete: false,
  ...fields,
});

const notesServer = (...notes) => ({
  [`GET ${NOTES}`]: () => ({ success: true, data: notes }),
  [`POST ${NOTES}`]: ({ body }) => ({
    status: 201,
    success: true,
    data: note(99, body.text, {
      author: 'ada',
      can_delete: true,
      space: body.space_id ? { id: body.space_id, name: 'robot-arm', type: 'code-server' } : null,
    }),
  }),
  [`DELETE ${NOTES}/99`]: () => ({ success: true, message: 'Note deleted' }),
});

const manage = async (page, options) => {
  const panel = await openAdminPanel(page, '/admin/users', { users: [FERN], ...options });
  await page.getByRole('button', { name: 'Manage' }).click();
  return { ...panel, manager: page.getByRole('dialog', { name: 'fern' }) };
};

test('the Manage window opens on the limits and says how many notes there are', async ({ page }) => {
  const { manager } = await manage(page, { answers: notesServer(note(2, 'Second.'), note(1, 'First.')) });
  await expect(manager.getByRole('tab', { name: 'Account' })).toHaveAttribute('aria-selected', 'true');
  await expect(manager.getByRole('tab', { name: 'Notes 2' })).toBeVisible();
  await manager.getByLabel('Storage (GB)').fill('50');

  await manager.getByRole('tab', { name: 'Account' }).press('ArrowRight');
  await expect(manager.getByRole('tab', { name: 'Notes 2' })).toBeFocused();
  await expect(manager.getByRole('listitem')).toHaveText([/Second\./, /First\./]);
  await manager.getByLabel('Note', { exact: true }).fill('Half a thought');

  await manager.getByRole('tab', { name: 'Account' }).click();
  await expect(manager.getByLabel('Storage (GB)')).toHaveValue('50');
  await manager.getByRole('tab', { name: 'Notes 2' }).click();
  await expect(manager.getByLabel('Note', { exact: true })).toHaveValue('Half a thought');
});

test('a note is added as plain text, and deleting it asks first', async ({ page }) => {
  const { manager, callsTo } = await manage(page, { answers: notesServer(note(1, 'From grace.')) });
  await manager.getByRole('tab', { name: 'Notes' }).click();
  await manager.getByRole('button', { name: 'Add note' }).click();
  await expect(manager.getByRole('alert')).toHaveText('Write a note first.');

  await manager.getByLabel('Note', { exact: true }).fill('Asked on Slack.\n<b>Twice</b>');
  await manager.getByRole('button', { name: 'Add note' }).click();
  const added = manager.getByRole('listitem').first();
  await expect(added).toContainText('<b>Twice</b>');
  await expect(added).toContainText('ada');
  await expect(manager.getByLabel('Note', { exact: true })).toHaveValue('');
  await expect(manager.getByRole('tab', { name: 'Notes 2' })).toBeVisible();
  expect(callsTo(`POST ${NOTES}`)[0].body).toEqual({ text: 'Asked on Slack.\n<b>Twice</b>', space_id: null });

  await expect(manager.getByRole('button', { name: /^Delete the note/ })).toHaveCount(1);
  await added.getByRole('button').click();
  const question = page.getByRole('dialog', { name: 'Delete this note?' });
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(manager.getByRole('listitem')).toHaveCount(2);
  await added.getByRole('button').click();
  await question.getByRole('button', { name: 'Delete note' }).click();
  await expect(manager.getByRole('listitem')).toHaveCount(1);
  await expect(question).toHaveCount(0);
  await expect(manager).toBeVisible();
});

test("a space's window has the notes about its owner, and a new one says which space", async ({ page }) => {
  const notes = [5, 4, 3, 2, 1].map((id) => note(id, `Note ${id}.`));
  const { callsTo } = await openAdminPanel(page, '/admin/spaces', { spaces: [ROBOT], answers: notesServer(...notes) });
  await page.getByRole('button', { name: 'Moderate' }).click();
  const moderation = page.getByRole('dialog', { name: 'robot-arm #7' });
  await expect(moderation.getByRole('heading', { name: 'Notes about fern' })).toBeVisible();
  await expect(moderation.getByRole('listitem')).toHaveCount(3);
  await moderation.getByRole('button', { name: 'Show all 5' }).click();
  await expect(moderation.getByRole('listitem')).toHaveCount(5);

  await moderation.getByLabel('Note', { exact: true }).fill('Very busy.');
  await moderation.getByRole('button', { name: 'Add note' }).click();
  await expect(moderation.getByRole('listitem').first()).toContainText('about robot-arm #7');
  expect(callsTo(`POST ${NOTES}`)[0].body).toEqual({ text: 'Very busy.', space_id: 7 });
});

test('staff who cannot manage someone with a role see no notes and no tabs', async ({ page }) => {
  const grace = person(12, 'fern', { roles: [{ id: 1, name: 'Moderator', staff: true }] });
  const { manager, callsTo } = await manage(page, { me: staffWith('users.view', 'users.limits'), users: [grace] });
  await expect(manager).toContainText('Only superadmins can manage people with roles.');
  await expect(manager.getByRole('tab')).toHaveCount(0);
  expect(callsTo(`GET ${NOTES}`)).toHaveLength(0);
});

test("a space's window leaves the notes out for staff who may not read them", async ({ page }) => {
  const refused = () => ({ status: 403, success: false, message: 'Only superadmins can manage people with roles' });
  const options = { spaces: [ROBOT], answers: { [`GET ${NOTES}`]: refused } };
  const { callsTo } = await openAdminPanel(page, '/admin/spaces', {
    me: staffWith('users.view', 'spaces.view', 'moderation.lock'),
    ...options,
  });
  await page.getByRole('button', { name: 'Moderate' }).click();
  await expect(page.getByRole('button', { name: 'Lock space' })).toBeVisible();
  await expect.poll(() => callsTo(`GET ${NOTES}`).length).toBe(1);
  await expect(page.getByText('Notes about')).toHaveCount(0);
});
