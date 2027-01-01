import crypto from 'crypto';
import {
  listTestSandboxes,
  removeSandbox,
  setupCodeServer,
  startCodeServer,
} from '../../integrations/vercel-sandbox.js';
import { config } from '../../lib/config.js';
import { runOrCancel, runWithin, withinLimit } from '../../lib/deadline.js';
import { httpRequest } from '../../lib/http-client.js';
import { postgresStore } from '../../lib/http/rate-limit-store.js';
import { logger } from '../../lib/logger.js';
import { CLEAN_UP_LIMIT_MS } from '../../lib/run-limits.js';
import { newSpaceSecret } from '../../lib/space-tickets.js';
import { configFor } from './catalog.js';
import { createEditorSandbox } from './lifecycle.service.js';
import { getBootResults, recordMeasurement } from './measurements.repo.js';
import { RESULTS_KEPT_MS, regionsToTest, spacesHealth } from './space-health.js';
import { editorWorkspaceDir } from './workspace.js';

const TYPE = 'code-server';
const TEST_LIMIT_MS = 90 * 1000;
const RUN_LIMIT_MS = 4 * 60 * 1000;
const RESULTS_LIMIT_MS = 5 * 1000;

const log = logger.child({ job: 'test-spaces' });

const runs = postgresStore('test-spaces:');
runs.init({ windowMs: RUN_LIMIT_MS });

const recentResults = () => getBootResults(new Date(Date.now() - RESULTS_KEPT_MS));

const remove = async (name) => {
  try {
    await runWithin(CLEAN_UP_LIMIT_MS, () => removeSandbox(name));
    return true;
  } catch (err) {
    log.error('Failed to delete a test space', { sandbox: name, err });
    return false;
  }
};

const removeLeftovers = async () => {
  try {
    const removed = await Promise.all((await listTestSandboxes()).map(remove));
    return removed.filter(Boolean).length;
  } catch (err) {
    log.error('Failed to look for test spaces left behind', { err });
    return 0;
  }
};

const boot = async (name, region) => {
  const sandbox = await createEditorSandbox(name, TYPE, configFor(TYPE), region, { throwaway: true });
  const workspacePath = editorWorkspaceDir('test');
  const [url] = await Promise.all([
    startCodeServer(sandbox, { password: newSpaceSecret(), workspacePath }),
    setupCodeServer(sandbox, { workspacePath, hackatimeApiKey: null }),
  ]);
  const { status } = await httpRequest(url, { redirect: 'manual', retries: 3 });
  if (status !== 401) throw new Error(`The test space answered ${status} to a visitor without a pass`);
};

const testRegion = async (region) => {
  const name = `test-space-${crypto.randomUUID()}`;
  const startedAt = Date.now();
  let ok = true;
  try {
    await runOrCancel(TEST_LIMIT_MS, () => boot(name, region));
  } catch (err) {
    ok = false;
    log.error('A test space did not start', { region, sandbox: name, err });
  }
  await Promise.all([
    recordMeasurement({ kind: 'test', type: TYPE, region, valueMs: Date.now() - startedAt, ok }),
    remove(name),
  ]);
  return { region, ok };
};

export const testSpaces = async () => {
  const { totalHits } = await runs.increment('run');
  if (totalHits > 1) return { tested: [], leftovers: 0 };
  try {
    const leftovers = await removeLeftovers();
    const due = regionsToTest(await recentResults(), { now: Date.now(), paused: config.spacesCreationPaused });
    return { tested: await Promise.all(due.map(testRegion)), leftovers };
  } finally {
    await runs.resetKey('run');
  }
};

export const getSpacesHealth = async () => {
  const results = await withinLimit(recentResults(), AbortSignal.timeout(RESULTS_LIMIT_MS));
  return spacesHealth(results, { now: Date.now(), paused: config.spacesCreationPaused });
};
