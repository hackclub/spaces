import { expect, test } from '@playwright/test';
import { openAdminPanel, person, space, staffWith } from './support/admin.js';

const FERN = person(12, 'fern');
const ROBOT = space(7, 'robot-arm', FERN);
const LOCK = 'POST /admin/moderation/spaces/7/lock';
const MINING = "This space was using its machine for crypto mining, which isn't allowed on Spaces.";
const TRAFFIC = 'This space was sending a lot of traffic to other computers.';
const HOSTING = "This space was hosting something that isn't allowed on Spaces.";
const CHECKING = "We're checking something in this space, and we'll unlock it when we're done.";

const moderate = async (page, options) => {
  const panel = await openAdminPanel(page, '/admin/spaces', {
    spaces: [ROBOT],
    answers: { [LOCK]: () => ({ success: true, message: 'Space locked' }) },
    ...options,
  });
  await page.getByRole('button', { name: 'Moderate' }).click();
  const moderation = page.getByRole('dialog', { name: 'robot-arm #7' });
  return {
    ...panel,
    moderation,
    reason: moderation.getByLabel('Reason for locking'),
    pick: (name) => moderation.getByRole('button', { name, exact: true }).click(),
    question: page.getByRole('dialog', { name: 'Replace your reason with this one?' }),
  };
};

const lockSpace = async (page, moderation) => {
  await moderation.getByRole('button', { name: 'Lock space' }).click();
  await page.getByRole('dialog', { name: 'Lock robot-arm?' }).getByRole('button', { name: 'Lock space' }).click();
};

test('picking a reason fills the field, and picking another one swaps it', async ({ page }) => {
  const { moderation, reason, pick, question, callsTo } = await moderate(page);
  for (const [label, text] of [
    ['Crypto mining', MINING],
    ['Lots of traffic', TRAFFIC],
    ['Hosting something not allowed', HOSTING],
    ['Still checking', CHECKING],
  ]) {
    await pick(label);
    await expect(reason).toHaveValue(text);
    await expect(question).toHaveCount(0);
  }
  await lockSpace(page, moderation);
  await expect(moderation.getByText(`: ${CHECKING}`)).toBeVisible();
  await expect(moderation.getByRole('button', { name: 'Crypto mining' })).toHaveCount(0);
  expect(callsTo(LOCK).map(({ body }) => body)).toEqual([{ reason: CHECKING }]);
});

test('words someone typed are only replaced when they say so', async ({ page }) => {
  const { moderation, reason, pick, question, callsTo } = await moderate(page);
  await reason.fill('Report 12');
  await pick('Crypto mining');
  await expect(question).toContainText(MINING);
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(reason).toHaveValue('Report 12');

  await pick('Crypto mining');
  await question.getByRole('button', { name: 'Replace' }).click();
  await expect(reason).toHaveValue(MINING);

  await reason.fill(`${MINING}\nIt ran all night.`);
  await pick('Lots of traffic');
  await question.getByRole('button', { name: 'Cancel' }).click();
  await lockSpace(page, moderation);
  await expect(moderation.getByText('Space locked', { exact: true })).toBeVisible();
  expect(callsTo(LOCK).map(({ body }) => body)).toEqual([{ reason: `${MINING} It ran all night.` }]);
});

test('locking without a reason still gives an error', async ({ page }) => {
  const { moderation, pick, callsTo } = await moderate(page);
  const error = moderation.getByText('Give a reason. The owner sees it on their dashboard.');
  await moderation.getByRole('button', { name: 'Lock space' }).click();
  await expect(error).toBeVisible();
  await pick('Still checking');
  await expect(error).toHaveCount(0);
  expect(callsTo(LOCK)).toEqual([]);
});

test('the ready-made reasons are only for people who can lock', async ({ page }) => {
  const { moderation } = await moderate(page, { me: staffWith('spaces.view', 'moderation.full_access') });
  await expect(moderation.getByLabel('Reason for full access')).toBeVisible();
  await expect(moderation.getByRole('button', { name: 'Crypto mining' })).toHaveCount(0);
});
