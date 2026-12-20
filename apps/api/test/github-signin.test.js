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
