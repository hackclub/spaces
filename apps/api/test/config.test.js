import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { checkConfig } from '../src/lib/config.js';

const saved = process.env;
const key = Buffer.alloc(32, 1).toString('base64');

beforeEach(() => {
  process.env = {
    NODE_ENV: 'production',
    PG_CONNECTION_STRING: 'postgres://localhost/spaces',
    FRONTEND_URL: 'https://spaces.example.com',
    CRON_SECRET: 'cron',
    AIRTABLE_API_KEY: 'airtable',
    AIRTABLE_BASE_ID: 'base',
    HACKCLUB_CLIENT_ID: 'id',
    HACKCLUB_CLIENT_SECRET: 'secret',
    HACKCLUB_REDIRECT_URI: 'https://spaces.example.com/callback',
    VERIFICATION_CODE_PEPPER: 'pepper',
    SPACES_TICKET_KEY: key,
    HACKCLUB_CLUBS_API_KEY: 'clubs',
    SLACK_BOT_TOKEN: 'slack',
  };
});

afterEach(() => {
  process.env = saved;
});

test('a complete production configuration has nothing to report', () => {
  assert.deepEqual(checkConfig(), []);
});

test('production refuses to start without the code pepper or the ticket key', () => {
  for (const name of ['VERIFICATION_CODE_PEPPER', 'SPACES_TICKET_KEY']) {
    const value = process.env[name];
    delete process.env[name];
    assert.throws(checkConfig, new RegExp(`missing ${name}`));
    process.env[name] = '  ';
    assert.throws(checkConfig, new RegExp(`missing ${name}`));
    process.env[name] = value;
  }
});

test('production refuses a ticket key of the wrong length', () => {
  process.env.SPACES_TICKET_KEY = 'too-short';
  assert.throws(checkConfig, /SPACES_TICKET_KEY must be 32 bytes of base64/);
});

test('other malformed keys only cause a warning', () => {
  process.env.GITHUB_TOKEN_KEY = 'too-short';
  assert.deepEqual(checkConfig(), ['GITHUB_TOKEN_KEY is not 32 bytes of base64, so it is ignored']);
});

test('outside production neither secret is needed', () => {
  process.env = { NODE_ENV: 'development', PG_CONNECTION_STRING: 'postgres://localhost/spaces' };
  assert.deepEqual(checkConfig(), []);
  process.env.SPACES_TICKET_KEY = 'too-short';
  assert.deepEqual(checkConfig(), ['SPACES_TICKET_KEY is not 32 bytes of base64, so it is ignored']);
});
