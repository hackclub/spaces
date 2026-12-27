import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { finished } from './support/commands.js';

const { signOutBrowser } = await import('../src/integrations/vercel-sandbox.js');

test('signing a browser out waits for the space to delete its profile', async () => {
  const commands = [];
  const ok = await signOutBrowser({
    runCommand: async (command) => {
      commands.push(command);
      return finished();
    },
  });
  assert.equal(ok, true);
  const script = commands[0].args.at(-1);
  assert.match(script, /touch "\$request"/);
  assert.match(script, /pkill -KILL -x chromium/);

  const launcher = readFileSync(new URL('../../space-runtime/images/slick/run.sh', import.meta.url), 'utf8');
  const marker = script.match(/\$HOME\/(\.[a-z-]+)"/)[1];
  assert.ok(launcher.includes(`$HOME/${marker}`));
  assert.match(launcher, /rm -rf "\$HOME\/\.config\/chromium" "\$HOME\/\.cache\/chromium"/);
});

test('a browser that could not be signed out is reported as a failure', async () => {
  assert.equal(await signOutBrowser({ runCommand: async () => finished({ exitCode: 1 }) }), false);
});
