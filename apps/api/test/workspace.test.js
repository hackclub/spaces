import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseGithubRepo, sanitizeSpaceName, spaceNameFor, toSandboxPath } from '../src/modules/spaces/workspace.js';

test('space names keep letters, digits, dots, dashes and underscores, with spaces as dashes', () => {
  assert.equal(sanitizeSpaceName('  My Cool  Game! '), 'My-Cool-Game');
  assert.equal(sanitizeSpaceName('../../etc/passwd'), 'etcpasswd');
  assert.equal(sanitizeSpaceName('...hidden'), 'hidden');
  assert.equal(sanitizeSpaceName('x'.repeat(100)).length, 64);
  assert.equal(sanitizeSpaceName(undefined), '');
});

test('GitHub repos are read from links, owner/name pairs and clone URLs', () => {
  const expected = { owner: 'hackclub', name: 'spaces', url: 'https://github.com/hackclub/spaces.git' };
  for (const value of [
    'hackclub/spaces',
    'https://github.com/hackclub/spaces',
    'github.com/hackclub/spaces.git',
    'https://www.github.com/hackclub/spaces/tree/main/apps',
    'https://github.com/hackclub/spaces?tab=readme',
  ]) {
    assert.deepEqual(parseGithubRepo(value), expected, value);
  }
  assert.equal(parseGithubRepo('   '), null);
  assert.equal(parseGithubRepo(null), null);
});

test('anything that is not a GitHub repo is refused with a 400', () => {
  for (const value of ['https://gitlab.com/a/b', 'hackclub', 'hackclub/.hidden', `hackclub/${'x'.repeat(300)}`]) {
    assert.throws(
      () => parseGithubRepo(value),
      (/** @type {any} */ error) => error.status === 400,
      value,
    );
  }
});

test('workspace paths always end up inside the sandbox folder', () => {
  assert.equal(toSandboxPath('/vercel/sandbox/my-game'), '/vercel/sandbox/my-game');
  assert.equal(toSandboxPath('my-game'), '/vercel/sandbox/my-game');
  assert.equal(toSandboxPath('/config/workspace'), '/vercel/sandbox/workspace');
  assert.equal(toSandboxPath('/vercel/sandbox/../../etc'), '/vercel/sandbox/workspace');
  assert.equal(toSandboxPath('/etc/passwd'), '/vercel/sandbox/workspace');
  assert.equal(toSandboxPath(''), '/vercel/sandbox/workspace');
  assert.equal(spaceNameFor('/vercel/sandbox/my-game'), 'my-game');
});
