import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { test } from 'node:test';

const runModule = async (source) => {
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '--eval', source], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      LOG_LEVEL: 'error',
      PG_CONNECTION_STRING: 'postgres://test:test@127.0.0.1:9/test',
      FRONTEND_URL: 'http://localhost:5173',
    },
  });
  return JSON.parse(stdout.trim().split('\n').at(-1));
};

test('starting the API does not load the packages only some requests need', async () => {
  const loaded = await runModule(`
    import { registerHooks } from 'node:module';
    const wanted = new Set();
    registerHooks({
      resolve(specifier, context, next) {
        wanted.add(specifier);
        return next(specifier, context);
      },
    });
    await import('./src/app.js');
    console.log(JSON.stringify([...wanted]));
    process.exit(0);
  `);
  assert.ok(loaded.includes('express'));
  const heavy = /^(@vercel\/|airtable$|@modelcontextprotocol\/)/;
  assert.deepEqual(
    loaded.filter((name) => heavy.test(name)),
    [],
  );
});

test('a package that failed to load is loaded again the next time it is needed', async () => {
  const answers = await runModule(`
    import { registerHooks } from 'node:module';
    let tries = 0;
    registerHooks({
      resolve(specifier, context, next) {
        if (specifier !== '@vercel/sandbox') return next(specifier, context);
        return { url: 'fake:sandbox', shortCircuit: true };
      },
      load(url, context, next) {
        if (url !== 'fake:sandbox') return next(url, context);
        tries += 1;
        if (tries === 1) throw new Error('Too many open files');
        return {
          format: 'module',
          shortCircuit: true,
          source: 'export const Sandbox = { get: async ({ name }) => ({ name }) }; export const Snapshot = {};',
        };
      },
    });
    const { findSandbox } = await import('./src/integrations/vercel-sandbox.js');
    const look = () => findSandbox('space-a').then((sandbox) => sandbox.name, (err) => err.message);
    console.log(JSON.stringify([await look(), await look(), await look()]));
    process.exit(0);
  `);
  assert.deepEqual(answers, ['Too many open files', 'space-a', 'space-a']);
});
