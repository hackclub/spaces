import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { runStartupScript } from '../src/integrations/vercel-sandbox.js';

const fakeSandbox = ({ fails = false } = {}) => {
  const commands = [];
  return {
    commands,
    runCommand: async (params) => {
      if (fails) throw new Error('nope');
      commands.push(params);
    },
  };
};

const hasBash = spawnSync('bash', ['-c', 'true']).status === 0;

const runInHome = (script, home) =>
  spawnSync('bash', ['-c', script], { env: { ...process.env, HOME: home }, encoding: 'utf8' });

const tempHome = () => fs.mkdtempSync(path.join(os.tmpdir(), 'spaces-startup-'));

test('the startup script starts in the background so the space does not wait for it', async () => {
  const sandbox = fakeSandbox();
  await runStartupScript(sandbox);
  assert.equal(sandbox.commands.length, 1);
  assert.equal(sandbox.commands[0].detached, true);
  assert.equal(sandbox.commands[0].sudo, false);
});

test('a desktop space runs the startup script inside the app as its user', async () => {
  const sandbox = fakeSandbox();
  await runStartupScript(sandbox, { desktop: true });
  const script = sandbox.commands[0].args.at(-1);
  assert.match(script, /docker exec -i -u abc -e HOME=\/config /);
  assert.match(script, /sudo -u abc .*HOME=\/config bash -s/);
  assert.equal(sandbox.commands[0].sudo, true);
});

test('a failure to start the script does not stop the space from starting', async () => {
  await assert.doesNotReject(runStartupScript(fakeSandbox({ fails: true })));
});

test('the startup script runs from the home folder and logs what it printed', { skip: !hasBash }, async () => {
  const home = tempHome();
  fs.mkdirSync(path.join(home, '.spaces'));
  fs.writeFileSync(path.join(home, '.spaces', 'startup.sh'), 'echo "hello from $(basename "$PWD")"\nexit 3\n');
  const sandbox = fakeSandbox();
  await runStartupScript(sandbox);

  const result = runInHome(sandbox.commands[0].args.at(-1), home);
  assert.equal(result.status, 0);
  const log = fs.readFileSync(path.join(home, '.spaces', 'startup.log'), 'utf8');
  assert.match(log, /^Started /);
  assert.match(log, new RegExp(`hello from ${path.basename(home)}`));
  assert.match(log, /Finished with exit code 3/);
});

test('nothing runs and no log is written when there is no startup script', { skip: !hasBash }, async () => {
  const home = tempHome();
  const sandbox = fakeSandbox();
  await runStartupScript(sandbox);

  assert.equal(runInHome(sandbox.commands[0].args.at(-1), home).status, 0);
  assert.equal(fs.existsSync(path.join(home, '.spaces')), false);
});
