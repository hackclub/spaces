import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  EMAIL_REGEX,
  USERNAME_REGEX,
  likePattern,
  maskEmail,
  normalizeEmail,
  sameMailbox,
  validateExtensionList,
} from '../src/lib/validation.js';

test('email addresses need a name, a domain and a dot', () => {
  for (const email of ['a@example.com', 'first.last@mail.school.org']) assert.match(email, EMAIL_REGEX);
  for (const email of ['a@example', '@example.com', 'a b@example.com', 'a@@example.com', 'a@example..com']) {
    assert.doesNotMatch(email, EMAIL_REGEX);
  }
});

test('usernames are 3 to 30 letters, digits, dashes or underscores', () => {
  for (const name of ['abc', 'hack_club-2026', 'a'.repeat(30)]) assert.match(name, USERNAME_REGEX);
  for (const name of ['ab', 'a'.repeat(31), 'has space', 'dots.are.out']) assert.doesNotMatch(name, USERNAME_REGEX);
});

test('normalizeEmail trims and lowercases, and refuses anything that is not a string', () => {
  assert.equal(normalizeEmail('  Someone@Example.COM '), 'someone@example.com');
  assert.equal(normalizeEmail(''), null);
  assert.equal(normalizeEmail(42), null);
});

test('versions of one address share a mailbox, and dots only stop counting at Gmail', () => {
  assert.ok(sameMailbox('kid+2@example.com', 'Kid@example.com'));
  assert.ok(sameMailbox('k.i.d+spaces@gmail.com', 'kid@googlemail.com'));
  assert.ok(!sameMailbox('first.last@example.com', 'firstlast@example.com'));
  assert.ok(!sameMailbox('kid@example.com', 'kid@example.org'));
  assert.ok(!sameMailbox('+a@example.com', '+b@example.com'));
});

test('maskEmail keeps the first letter and the domain', () => {
  assert.equal(maskEmail('someone@example.com'), 's***@example.com');
  assert.equal(maskEmail('not-an-email'), 'not-an-email');
  assert.equal(maskEmail(undefined), null);
});

test('likePattern escapes LIKE wildcards so searches match them literally', () => {
  const backslash = String.fromCharCode(92);
  assert.equal(likePattern(`50%_Off${backslash}`), `%50\\%\\_off${backslash}${backslash}%`);
});

test('extension lists are trimmed, deduplicated and checked', () => {
  assert.deepEqual(validateExtensionList(''), { valid: true, normalized: null });
  assert.deepEqual(validateExtensionList(' ms-python.python\r\n\nMS-Python.Python\nesbenp.prettier-vscode '), {
    valid: true,
    normalized: 'ms-python.python\nesbenp.prettier-vscode',
  });
  assert.equal(validateExtensionList('not an id').valid, false);
  assert.equal(validateExtensionList(['ms-python.python']).valid, false);
  const tooMany = Array.from({ length: 31 }, (_, index) => `publisher.extension${index}`).join('\n');
  assert.deepEqual(validateExtensionList(tooMany), { valid: false, message: 'You can add up to 30 extensions' });
});
