import { mock } from 'node:test';

export const testDatabaseUrl = process.env.TEST_DATABASE_URL || null;

export const needsDatabase = testDatabaseUrl
  ? false
  : 'Set TEST_DATABASE_URL to a throwaway Postgres database to run this';

export const airtableRecords = [];
export const sandboxCalls = [];
let airtableIds = 0;

class FakeAirtableTable {
  constructor(name) {
    this.name = name;
  }

  async create(fields) {
    airtableIds += 1;
    const id = `rec${airtableIds}`;
    airtableRecords.push({ table: this.name, id, fields });
    return { id, fields };
  }

  async destroy(ids) {
    for (const id of ids) {
      const index = airtableRecords.findIndex((record) => record.table === this.name && record.id === id);
      if (index !== -1) airtableRecords.splice(index, 1);
    }
    return ids.map((id) => ({ id }));
  }

  select() {
    return {
      all: async () => airtableRecords.filter((record) => record.table === this.name),
    };
  }

  async update(id, fields) {
    const record = airtableRecords.find((row) => row.table === this.name && row.id === id);
    if (!record) throw Object.assign(new Error('Record not found'), { statusCode: 404 });
    record.fields = { ...record.fields, ...fields };
    return record;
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
  list: fake('Sandbox.list', () => ({
    json: { sandboxes: [] },
    sandboxes: [],
    toArray: async () => [],
    async *[Symbol.asyncIterator]() {},
  })),
};

const FakeSnapshot = {
  get: fake('Snapshot.get', () => {
    throw notFound();
  }),
  list: fake('Snapshot.list', () => ({ json: { snapshots: [] }, snapshots: [], toArray: async () => [] })),
};

const FakeDrive = {
  getOrCreate: fake('Drive.getOrCreate', () => {
    throw new Error('Vercel Drives are faked in tests, so no drive can be created');
  }),
  get: fake('Drive.get', () => {
    throw notFound();
  }),
};

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

const localOnlyFetch = (realFetch) => (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (!LOCAL_HOSTS.has(url.hostname)) {
    return Promise.reject(new Error(`Tests never call ${url.host}; fake it instead`));
  }
  return realFetch(input, init);
};

export const clubDirectory = new Map();
export const clubsApi = { down: false, lookups: 0, answerAfter: null };

const directoryEntry = (email) => clubDirectory.get(String(email).toLowerCase()) ?? null;

const fakeClubsApi = {
  fetchClubByName: async (clubName) => ({ club_name: clubName }),
  checkLeaderStatus: async (email) => {
    clubsApi.lookups++;
    await clubsApi.answerAfter;
    if (clubsApi.down) return { isLeader: false, clubName: null, failed: true };
    const entry = directoryEntry(email);
    return entry?.role === 'leader' ? { isLeader: true, clubName: entry.club } : { isLeader: false, clubName: null };
  },
  checkMemberStatus: async (email) => {
    if (clubsApi.down) return { isMember: false, clubName: null, failed: true };
    const entry = directoryEntry(email);
    return entry?.role === 'member' ? { isMember: true, clubName: entry.club } : { isMember: false, clubName: null };
  },
  checkClubAffiliation: async (email) => {
    if (clubsApi.down) return { affiliated: false, role: null, clubName: null, failed: true };
    const entry = directoryEntry(email);
    return entry
      ? { affiliated: true, role: entry.role, clubName: entry.club }
      : { affiliated: false, role: null, clubName: null };
  },
  getClubShips: async () => [],
  getClubInfo: async () => null,
  getClubLevel: async () => null,
  getClubStatus: async () => null,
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

  mock.module(new URL('../../src/integrations/clubs-api.js', import.meta.url).href, { exports: fakeClubsApi });
  mock.module('airtable', { exports: { default: FakeAirtable } });
  mock.module('@vercel/sandbox', { exports: { Sandbox: FakeSandbox, Snapshot: FakeSnapshot } });
  mock.module('@vercel/drives', { exports: { Drive: FakeDrive } });
  globalThis.fetch = localOnlyFetch(globalThis.fetch);
};
