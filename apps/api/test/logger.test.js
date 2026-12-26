import assert from 'node:assert/strict';
import { test } from 'node:test';
import { logger, runWithRequestId } from '../src/lib/logger.js';

const capture = (task) => {
  const lines = [];
  const original = { out: process.stdout.write, err: process.stderr.write };
  process.stdout.write = process.stderr.write = (chunk) => {
    lines.push(String(chunk));
    return true;
  };
  try {
    task();
  } finally {
    process.stdout.write = original.out;
    process.stderr.write = original.err;
  }
  return lines;
};

const withEnv = (env, task) => {
  const saved = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  try {
    return task();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
};

test('production logs are JSON lines with the request id and redacted secrets', () => {
  const [line] = withEnv({ NODE_ENV: 'production', LOG_LEVEL: 'info' }, () =>
    capture(() => {
      runWithRequestId('req-1', () =>
        logger.error('Something failed', {
          err: new Error('boom'),
          email: 'someone@example.com',
          headers: { authorization: 'Bearer abc', cookie: 'auth_token=abc' },
          spaceId: 7,
        }),
      );
    }),
  );
  const entry = JSON.parse(line);
  assert.equal(entry.level, 'error');
  assert.equal(entry.msg, 'Something failed');
  assert.equal(entry.requestId, 'req-1');
  assert.equal(entry.spaceId, 7);
  assert.equal(entry.email, '[redacted]');
  assert.deepEqual(entry.headers, { authorization: '[redacted]', cookie: '[redacted]' });
  assert.equal(entry.err.message, 'boom');
  assert.match(entry.err.stack, /boom/);
});

test('development logs are readable and below-level entries are dropped', () => {
  const lines = withEnv({ NODE_ENV: 'development', LOG_LEVEL: 'warn' }, () =>
    capture(() => {
      logger.info('hidden');
      logger.child({ job: 'auto-stop' }).warn('Shown', { spaceId: 3 });
    }),
  );
  assert.equal(lines.length, 1);
  assert.match(lines[0], /WARN {2}Shown job=auto-stop spaceId=3/);
});
