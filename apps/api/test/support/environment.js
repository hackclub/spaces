import { mock } from 'node:test';

export const testDatabaseUrl = process.env.TEST_DATABASE_URL || null;

export const needsDatabase = testDatabaseUrl
  ? false
  : 'Set TEST_DATABASE_URL to a throwaway Postgres database to run this';

export const airtableRecords = [];
export const sandboxCalls = [];

class FakeAirtableTable {
  constructor(name) {
    this.name = name;
  }

  async create(fields) {
    const id = `rec${airtableRecords.length + 1}`;
    airtableRecords.push({ table: this.name, id, fields });
    return { id, fields };
  }

  async destroy(ids) {
    return ids.map((id) => ({ id }));
  }
}

class FakeAirtable {
  base() {
    return (name) => new FakeAirtableTable(name);
  }
}

const notFound = () => Object.assign(new Error('Not found'), { response: { status: 404 } });

const fake =
  (name, answer) =>
  async (...args) => {
    sandboxCalls.push({ name, args });
    return answer();
  };

const FakeSandbox = {
  create: fake('Sandbox.create', () => {
    throw new Error('Vercel Sandbox is faked in tests, so no sandbox can be created');
  }),
  get: fake('Sandbox.get', () => {
    throw notFound();
  }),
  list: fake('Sandbox.list', () => ({ json: { sandboxes: [] }, sandboxes: [], toArray: async () => [] })),
};

const FakeSnapshot = {
  get: fake('Snapshot.get', () => {
    throw notFound();
  }),
  list: fake('Snapshot.list', () => ({ json: { snapshots: [] }, snapshots: [], toArray: async () => [] })),
};

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

const localOnlyFetch = (realFetch) => (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (!LOCAL_HOSTS.has(url.hostname)) {
    return Promise.reject(new Error(`Tests never call ${url.host}; fake it instead`));
  }
  return realFetch(input, init);
};

export const useTestEnvironment = () => {
  if (testDatabaseUrl && !/test/i.test(new URL(testDatabaseUrl).pathname)) {
    throw new Error('TEST_DATABASE_URL must name a database with "test" in its name, because the tests empty it');
  }

  Object.assign(process.env, {
    NODE_ENV: 'test',
    LOG_LEVEL: 'error',
    PG_CONNECTION_STRING: testDatabaseUrl ?? 'postgres://test:test@127.0.0.1:9/test',
    FRONTEND_URL: 'http://localhost:5173',
    AIRTABLE_API_KEY: 'test-key',
    AIRTABLE_BASE_ID: 'test-base',
    CRON_SECRET: 'test-cron-secret',
  });

  mock.module('airtable', { exports: { default: FakeAirtable } });
  mock.module('@vercel/sandbox', { exports: { Sandbox: FakeSandbox, Snapshot: FakeSnapshot } });
  globalThis.fetch = localOnlyFetch(globalThis.fetch);
};
