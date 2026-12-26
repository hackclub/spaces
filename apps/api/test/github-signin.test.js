import assert from 'node:assert/strict';
import { test } from 'node:test';

const { signInGithub, signOutGithub } = await import('../src/integrations/vercel-sandbox.js');

const failingSandbox = (output) => ({
  runCommand: async () => ({ exitCode: 1, output: async () => output, stdout: async () => '' }),
});

const captureErrors = async (task) => {
  const lines = [];
  const original = process.stderr.write;
  process.stderr.write = (chunk) => {
    lines.push(String(chunk));
    return true;
  };
  try {
    await task();
  } finally {
    process.stderr.write = original;
  }
  return lines.join('');
};

test("a failed GitHub sign-in logs gh's last line without the token", async () => {
  const token = 'gho_SuperSecretToken123';
  const logs = await captureErrors(async () => {
    const ok = await signInGithub(
      failingSandbox(`warning\nerror validating token: missing required scope 'read:org' for ${token}\n`),
      { token, login: 'robotmaker', id: 7, name: 'Robot' },
    );
    assert.equal(ok, false);
  });

  assert.match(logs, /Failed to sign the space in to GitHub/);
  assert.match(logs, /exitCode=1/);
  assert.match(logs, /output=error validating token: missing required scope 'read:org' for \[token\]/);
  assert.doesNotMatch(logs, /SuperSecret/);
});

test('a failed sign-out with no output logs output as null', async () => {
  const logs = await captureErrors(async () => {
    assert.equal(await signOutGithub(failingSandbox('')), false);
  });
  assert.match(logs, /Failed to sign the space out of GitHub/);
  assert.match(logs, /output=null/);
});

const recordingSandbox = (commands) => ({
  runCommand: async (command) => {
    commands.push(command);
    return { exitCode: 0, output: async () => '', stdout: async () => '' };
  },
});

test("sign-in writes gh's login itself, since gh auth login demands the full repo scope", async () => {
  const commands = [];
  const ok = await signInGithub(recordingSandbox(commands), {
    token: 'gho_abc',
    login: 'robotmaker',
    id: 7,
    name: '',
  });
  assert.equal(ok, true);
  const [{ args, env }] = commands;
  const script = args.at(-1);
  assert.doesNotMatch(script, /gh auth login/);
  assert.match(script, /hosts\.yml/);
  assert.match(script, /gh auth setup-git/);
  assert.equal(env.GITHUB_LOGIN, 'robotmaker');
  assert.equal(env.GIT_NAME, 'robotmaker');
  assert.equal(env.GIT_EMAIL, '7+robotmaker@users.noreply.github.com');
  assert.doesNotMatch(script, /gho_abc/);
});

test('desktop sign-in passes the GitHub login into the app', async () => {
  const commands = [];
  await signInGithub(
    recordingSandbox(commands),
    { token: 'gho_abc', login: 'robotmaker', id: 7, name: '' },
    { desktop: true },
  );
  const script = commands[0].args.at(-1);
  assert.match(script, /-e GITHUB_LOGIN /);
  assert.match(script, /--preserve-env=GITHUB_LOGIN_TOKEN,GITHUB_LOGIN,/);
});

test('sign-out removes the login without revoking the token at GitHub', async () => {
  const commands = [];
  await signOutGithub(recordingSandbox(commands));
  assert.match(commands[0].args.at(-1), /gh auth logout --hostname github\.com --no-revoke/);
});
