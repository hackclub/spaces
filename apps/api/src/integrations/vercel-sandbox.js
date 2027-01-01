import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { gzipSync } from 'zlib';
import { createSpaceTicket } from '../lib/space-tickets.js';
import { BadRequest, ServiceUnavailable } from '../lib/errors.js';
import { config } from '../lib/config.js';
import { logger } from '../lib/logger.js';
import { timeCommand, timeStep } from '../lib/step-times.js';
import { answerWithin, gotNoAnswer, limitedTo, runWithin, withinLimit } from '../lib/deadline.js';
import {
  ACTIVITY_FILE,
  IDLE_LIMIT_MS,
  MAX_RUN_MS,
  MOVE_LIMIT_MS,
  SESSION_TIMEOUT_MS,
  TEMPLATE_BUILD_LIMIT_MS,
} from '../lib/run-limits.js';
import { CODE_SERVER, TERMINAL_WAKATIME, WAKATIME_CLI } from './sandbox-tools.js';

export const CODE_SERVER_PORT = 8080;
export const SANDBOX_IMAGE = 'vercel/sandbox/universal';
export const SANDBOX_ROOT = '/vercel/sandbox';

const MINUTE = 60 * 1000;

const sandboxSdk = () => import('@vercel/sandbox');
const drivesSdk = () => import('@vercel/drives');

const VCPUS = config.sandboxVcpus;

const credentials = () => {
  if (!config.vercel.token) {
    return {};
  }

  return {
    token: config.vercel.token,
    teamId: config.vercel.teamId,
    projectId: config.vercel.projectId,
  };
};

export const sandboxNameFor = (uuid) => `space-${uuid}`;

export const hackatimeMachineFor = (spaceId) => `hackclub-spaces-${spaceId}`;

const SET_HACKATIME_KEY =
  'if grep -q "^api_key" "$FILE"; then sed -i "s/^api_key.*/api_key = $KEY/" "$FILE"; else sed -i "/^\\[settings\\]/a api_key = $KEY" "$FILE"; fi';

const TAG_HACKATIME_HOSTNAME =
  '[ -z "$MACHINE" ] || { if grep -q "^hostname" "$FILE"; then sed -i "s/^hostname.*/hostname = $MACHINE/" "$FILE"; else sed -i "/^\\[settings\\]/a hostname = $MACHINE" "$FILE"; fi; }';

const CREATE_LIMIT_MS = 45 * 1000;

/**
 * @param {any} params
 * @param {{ signal?: AbortSignal, triesLeft?: number }} [options]
 */
const createMachine = async (params, { signal, triesLeft = 1 } = {}) => {
  const limit = limitedTo(CREATE_LIMIT_MS);
  try {
    return await answerWithin(signal ? AbortSignal.any([limit, signal]) : limit, async (either) => {
      const { Sandbox } = await sandboxSdk();
      return Sandbox.create({ ...credentials(), ...params, signal: either });
    });
  } catch (err) {
    if (!limit.aborted || signal?.aborted || triesLeft === 0) throw err;
    logger.warn(`Creating ${params.name} got no answer, trying again`, { afterMs: CREATE_LIMIT_MS });
    await removeSandbox(params.name);
    return createMachine(params, { signal, triesLeft: triesLeft - 1 });
  }
};

const TEST_TAGS = { app: 'spaces-test' };

const KEPT = {
  timeout: SESSION_TIMEOUT_MS,
  persistent: true,
  snapshotExpiration: 0,
  keepLastSnapshots: { count: 1, deleteEvicted: true },
  tags: { app: 'spaces' },
};

const THROWAWAY = { timeout: 5 * MINUTE, persistent: false, tags: TEST_TAGS };

export const createSandbox = (
  name,
  {
    port = CODE_SERVER_PORT,
    vcpus = VCPUS,
    snapshotId = null,
    image = SANDBOX_IMAGE,
    region,
    failoverRegions = [],
    throwaway = false,
  },
) =>
  createMachine({
    name,
    ...(snapshotId ? { source: { type: 'snapshot', snapshotId } } : { image }),
    region,
    failoverRegions,
    ports: [port],
    resources: { vcpus },
    ...(throwaway ? THROWAWAY : KEPT),
  });

const LIST_PAGE_SIZE = 50;

export const getSandboxStats = async () => {
  const { Sandbox, Snapshot } = await sandboxSdk();
  const [sandboxes, snapshots] = await Promise.all([
    Sandbox.list({ ...credentials(), limit: LIST_PAGE_SIZE, tags: { app: 'spaces' } }).then((result) =>
      result.toArray(),
    ),
    Snapshot.list({ ...credentials(), limit: LIST_PAGE_SIZE }).then((result) => result.toArray()),
  ]);
  const stored = snapshots.filter((snapshot) => snapshot.status === 'created');

  return {
    sandboxes: sandboxes.length,
    running: sandboxes.filter((sandbox) => sandbox.status === 'running').length,
    snapshots: stored.length,
    snapshotBytes: stored.reduce((total, snapshot) => total + snapshot.sizeBytes, 0),
  };
};

const RUNNING_LOOKBACK_MS = SESSION_TIMEOUT_MS + 60 * MINUTE;

const LIST_LIMIT_MS = 20 * 1000;

export const listRunningSandboxes = async ({ now = Date.now() } = {}) => {
  const { Sandbox } = await sandboxSdk();
  const running = [];
  const newestFirst = await Sandbox.list({
    ...credentials(),
    limit: LIST_PAGE_SIZE,
    sortBy: 'statusUpdatedAt',
    sortOrder: 'desc',
    signal: AbortSignal.timeout(LIST_LIMIT_MS),
  });
  for await (const { name, status, tags, statusUpdatedAt = now } of newestFirst) {
    if (now - statusUpdatedAt > RUNNING_LOOKBACK_MS) break;
    if (status === 'running' && tags?.app === 'spaces') running.push({ name, startedAt: statusUpdatedAt });
  }
  return running;
};

export const listTestSandboxes = () =>
  answerWithin(limitedTo(LIST_LIMIT_MS), async (signal) => {
    const { Sandbox } = await sandboxSdk();
    const found = await Sandbox.list({ ...credentials(), limit: LIST_PAGE_SIZE, tags: TEST_TAGS, signal });
    return (await found.toArray()).map(({ name }) => name);
  });

export const listStoredSizes = async () => {
  const { Sandbox, Snapshot } = await sandboxSdk();
  const [sandboxes, snapshots] = await Promise.all([
    Sandbox.list({ ...credentials(), limit: LIST_PAGE_SIZE, tags: { app: 'spaces' } }).then((result) =>
      result.toArray(),
    ),
    Snapshot.list({ ...credentials(), limit: LIST_PAGE_SIZE }).then((result) => result.toArray()),
  ]);
  const sizes = new Map(
    snapshots.filter((snapshot) => snapshot.status === 'created').map((snapshot) => [snapshot.id, snapshot.sizeBytes]),
  );
  return new Map(
    sandboxes
      .filter((sandbox) => sizes.has(sandbox.currentSnapshotId))
      .map((sandbox) => [sandbox.name, sizes.get(sandbox.currentSnapshotId)]),
  );
};

const DAY_MS = 24 * 60 * 60 * 1000;

export const findOrphanSnapshots = async ({ keep = new Set(), minAgeMs = DAY_MS, now = Date.now() } = {}) => {
  const { Sandbox, Snapshot } = await sandboxSdk();
  const [sandboxes, snapshots] = await Promise.all([
    Sandbox.list({ ...credentials(), limit: LIST_PAGE_SIZE }).then((result) => result.toArray()),
    Snapshot.list({ ...credentials(), limit: LIST_PAGE_SIZE }).then((result) => result.toArray()),
  ]);
  const inUse = new Set([...keep, ...sandboxes.map((sandbox) => sandbox.currentSnapshotId).filter(Boolean)]);
  const parents = new Map(snapshots.map((snapshot) => [snapshot.id, snapshot.parentId]));
  for (const id of inUse) {
    const parent = parents.get(id);
    if (parent) inUse.add(parent);
  }
  return snapshots.filter(
    (snapshot) => snapshot.status === 'created' && !inUse.has(snapshot.id) && now - snapshot.createdAt >= minAgeMs,
  );
};

const UPDATE_LIMIT_MS = 15 * 1000;

export const matchSessionTimeout = async (sandbox) => {
  if (sandbox.timeout === SESSION_TIMEOUT_MS) return false;
  try {
    await sandbox.update({ timeout: SESSION_TIMEOUT_MS }, { signal: limitedTo(UPDATE_LIMIT_MS) });
    return true;
  } catch (err) {
    logger.error(`Failed to set the session length of ${sandbox.name}`, { err });
    return false;
  }
};

const ACTIVITY_ENV = {
  SPACE_ACTIVITY_FILE: ACTIVITY_FILE,
  SPACE_IDLE_LIMIT_MS: String(IDLE_LIMIT_MS),
  SPACE_MAX_RUN_MS: String(MAX_RUN_MS),
};

const READ_ACTIVITY = '[ -f "$FILE" ] && [ ! -L "$FILE" ] || exit 3; timeout 5 head -c 4096 -- "$FILE"';
const ACTIVITY_READ_TIMEOUT_MS = 8 * 1000;

const asTime = (value, now) => (Number.isFinite(value) && value > 0 ? Math.min(value, now) : 0);

const PING_FRESH_MS = 6 * 60 * 1000;
const CLOCK_SKEW_MS = 60 * 1000;
const MAX_PING_MS = 60 * 1000;

const asPing = (value, now) => {
  if (!value || typeof value !== 'object') return null;
  const { ms, at } = value;
  if (!Number.isFinite(ms) || ms <= 0 || ms > MAX_PING_MS) return null;
  if (!Number.isFinite(at) || at < now - PING_FRESH_MS || at > now + CLOCK_SKEW_MS) return null;
  return { ms: Math.round(ms) };
};

const COMMAND_READ_LIMIT = 10 * 1024 * 1024;
const COMMAND_GRACE_MS = 10 * 1000;
const COMMAND_START_LIMIT_MS = 45 * 1000;
const LAST_OUTPUT_LIMIT_MS = 30 * 1000;
const EXIT_ANSWER_LIMIT_MS = 10 * 1000;
const KILL_LIMIT_MS = 10 * 1000;
const KILLED_EXIT_CODE = 137;
const PRINTED_TOO_MUCH = 'The command printed more than 10 MB, so it was stopped.';
const TOOK_TOO_LONG = 'The command passed its time limit, so it was stopped.';

const lastPart = (text, keep) => (text.length > keep ? text.slice(-keep) : text);

const collectOutput = async (logs, output, keep) => {
  let read = 0;
  for await (const { stream, data } of logs) {
    read += data.length;
    output[stream] = lastPart(output[stream] + data, keep);
    output.both = lastPart(output.both + data, keep);
    if (read > COMMAND_READ_LIMIT) return PRINTED_TOO_MUCH;
  }
  return null;
};

const startCommand = (sandbox, command, signal = undefined) =>
  timeCommand(() =>
    answerWithin(limitedTo(COMMAND_START_LIMIT_MS, signal), (limit) =>
      sandbox.runCommand({ ...command, detached: true, signal: limit }),
    ),
  );

const never = () => new Promise(() => {});

/**
 * @param {any} sandbox
 * @param {{ cmd: string, args?: string[], env?: Record<string, string>, sudo?: boolean }} command
 * @param {{ timeoutMs?: number, keep?: number, signal?: AbortSignal }} [options]
 */
export const runBounded = async (
  sandbox,
  command,
  { timeoutMs = MINUTE, keep = COMMAND_READ_LIMIT, signal: cancel } = {},
) => {
  const startedAt = Date.now();
  const signal = limitedTo(timeoutMs + COMMAND_GRACE_MS, cancel);
  const running = await startCommand(sandbox, { ...command, timeoutMs }, signal);
  const output = { stdout: '', stderr: '', both: '' };
  const logs = running.logs({ signal });
  const exited = running.wait({ signal });
  exited.catch(() => {});

  const outputLost = exited.then(() => withinLimit(never(), AbortSignal.timeout(LAST_OUTPUT_LIMIT_MS)), never);

  const kill = () => running.kill('SIGKILL', { abortSignal: AbortSignal.timeout(KILL_LIMIT_MS) }).catch(() => {});
  try {
    const flooded = await Promise.race([collectOutput(logs, output, keep), outputLost]);
    if (flooded) {
      await kill();
      return { exitCode: KILLED_EXIT_CODE, stopped: flooded, ...output };
    }
    const { exitCode } = await withinLimit(exited, AbortSignal.timeout(EXIT_ANSWER_LIMIT_MS)).catch(() =>
      running.wait({ signal }),
    );
    const late = exitCode === KILLED_EXIT_CODE && Date.now() - startedAt >= timeoutMs;
    return { exitCode, stopped: late ? TOOK_TOO_LONG : null, ...output };
  } catch (err) {
    await kill();
    if (!signal.aborted || cancel?.aborted) throw err;
    return { exitCode: KILLED_EXIT_CODE, stopped: TOOK_TOO_LONG, ...output };
  } finally {
    logs.close();
  }
};

export const readSpaceActivity = async (sandbox, { now = Date.now() } = {}) => {
  const { exitCode, stdout } = await runBounded(
    sandbox,
    { cmd: 'bash', args: ['-c', READ_ACTIVITY], env: { FILE: ACTIVITY_FILE } },
    { timeoutMs: ACTIVITY_READ_TIMEOUT_MS, keep: 4096 },
  );
  if (exitCode !== 0) return null;
  try {
    const data = JSON.parse(stdout);
    return {
      startedAt: asTime(data.startedAt, now),
      lastInput: asTime(data.lastInput, now),
      lastBusy: asTime(data.lastBusy, now),
      ping: asPing(data.ping, now),
      updateReady: data.updateReady === true,
    };
  } catch {
    return null;
  }
};

const LOOKUP_LIMIT_MS = 10 * 1000;

const WAKE_LIMIT_MS = 45 * 1000;
const REMOVE_LIMIT_MS = 45 * 1000;

/**
 * @param {string} name
 * @param {{ triesLeft: number, wake?: boolean }} options
 */
const lookUp = async (name, { triesLeft, wake = false }) => {
  const limitMs = wake ? WAKE_LIMIT_MS : LOOKUP_LIMIT_MS;
  const signal = limitedTo(limitMs);
  try {
    return await answerWithin(signal, async () => {
      const { Sandbox } = await sandboxSdk();
      return Sandbox.get({ ...credentials(), name, signal, ...(wake ? { resume: true } : {}) });
    });
  } catch (err) {
    if (err?.response?.status === 404) {
      return null;
    }
    if (!signal.aborted || triesLeft === 0) throw err;
    logger.warn(`${wake ? 'Waking' : 'Looking up'} ${name} got no answer, trying again`, { afterMs: limitMs });
    return lookUp(name, { triesLeft: triesLeft - 1, wake });
  }
};

export const findSandbox = async (name) => (name ? lookUp(name, { triesLeft: 1 }) : null);

export const wakeSandbox = (name) => lookUp(name, { triesLeft: 1, wake: true });

/**
 * @param {any} sandbox
 * @param {{ deleteOrphanSnapshots?: boolean, limitMs?: number }} [options]
 */
export const deleteSandbox = async (sandbox, { limitMs = REMOVE_LIMIT_MS, ...options } = {}) => {
  try {
    await answerWithin(limitedTo(limitMs), (signal) => sandbox.delete({ ...options, signal }));
  } catch (err) {
    if (!notFound(err)) throw err;
  }
};

export const removeSandbox = async (name) => {
  const sandbox = await findSandbox(name);
  if (sandbox) await deleteSandbox(sandbox, { deleteOrphanSnapshots: true });
};

const SCRIPT_OUTPUT_KEPT = 64 * 1024;

/**
 * @param {any} sandbox
 * @param {string} script
 * @param {{ step?: string, env?: Record<string, string>, sudo?: boolean, timeoutMs?: number, login?: boolean, signal?: AbortSignal }} [options]
 */
const run = async (sandbox, script, { step, env, sudo = false, timeoutMs = 5 * MINUTE, login = true, signal } = {}) => {
  const command = { cmd: 'bash', args: [login ? '-lc' : '-c', script], env, sudo };
  const execute = () => runBounded(sandbox, command, { timeoutMs, keep: SCRIPT_OUTPUT_KEPT, signal });
  const { exitCode, stdout, both, stopped } = await (step ? timeStep(step, execute) : execute());

  if (exitCode !== 0) {
    const output = stopped ? `${both}\n${stopped}` : both;
    throw Object.assign(new Error(`Sandbox command exited with ${exitCode}: ${script}\n${output.slice(-2000)}`), {
      exitCode,
      output,
    });
  }

  return stdout;
};

const sanitizeExtensions = (extensions) => [
  ...new Set(
    (extensions || '')
      .split(/\r?\n/)
      .map((extension) => extension.trim().replace(/[^a-zA-Z0-9._-]/g, ''))
      .filter((extension) => /^[a-zA-Z0-9][a-zA-Z0-9_-]*\.[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(extension)),
  ),
];

const APPLY_THEME_SCRIPT = fs.readFileSync(
  new URL('../../../space-runtime/images/code-server/apply-theme.cjs', import.meta.url),
  'utf8',
);

const APPLY_DEFAULTS_SCRIPT = fs.readFileSync(
  new URL('../../../space-runtime/images/code-server/apply-defaults.cjs', import.meta.url),
  'utf8',
);

const waitUntil = (check, { seconds, failure, exitCode = 1 }) =>
  `for i in $(seq 1 ${seconds * 10}); do ${check} && break; [ "$i" = ${seconds * 10} ] && { echo "${failure}"; exit ${exitCode}; }; sleep 0.1; done`;

const EDITOR_INSTALL_LIMIT_SECONDS = 300;

const WAIT_FOR_EDITOR_INSTALL = waitUntil('command -v code-server >/dev/null 2>&1', {
  seconds: EDITOR_INSTALL_LIMIT_SECONDS,
  failure: "the editor wasn't installed",
});

const WAIT_FOR_EDITOR_START = waitUntil('[ -e "$EDITOR_STARTED" ]', {
  seconds: EDITOR_INSTALL_LIMIT_SECONDS,
  failure: "the editor didn't start",
});

const SET_UP_EDITOR = [
  `printf '%s' "$APPLY_DEFAULTS_SCRIPT" | node - >>/tmp/spaces-extensions.log 2>&1`,
  `installed=" $(code-server --list-extensions 2>/dev/null | tr '[:upper:]' '[:lower:]' | tr '\\n' ' ') "`,
  'for ext in $EXTENSIONS $THEME_EXTENSION; do',
  `  lower=$(printf '%s' "$ext" | tr '[:upper:]' '[:lower:]')`,
  `  case "$installed" in *" $lower "*) continue ;; esac`,
  `  code-server --install-extension "$ext" >>/tmp/spaces-extensions.log 2>&1 || echo "couldn't install $ext" >>/tmp/spaces-extensions.log`,
  'done',
  '[ -z "$THEME_NAME" ] || printf \'%s\' "$APPLY_THEME_SCRIPT" | node - >>/tmp/spaces-extensions.log 2>&1',
].join('\n');

const WAKATIME_EXTENSION = 'wakatime.vscode-wakatime';

const INSTALL_WAKATIME_THEN_SET_UP = [
  WAIT_FOR_EDITOR_START,
  'code-server --install-extension "$WAKATIME_EXTENSION" --force',
  'installed=$?',
  'bash -c "$SET_UP_EDITOR" </dev/null >/dev/null 2>&1 &',
  'exit $installed',
].join('\n');

/**
 * @param {any} sandbox
 * @param {{ extensions?: string, theme?: { name: string, extension?: string } | null, addWakatime?: boolean, editorStarted?: string | null }} [options]
 */
export const setUpEditor = async (
  sandbox,
  { extensions = '', theme = null, addWakatime = false, editorStarted = null } = {},
) => {
  const env = {
    EXTENSIONS: sanitizeExtensions(extensions).join(' '),
    THEME_EXTENSION: theme?.extension ?? '',
    THEME_NAME: theme?.name ?? '',
    APPLY_THEME_SCRIPT: theme ? APPLY_THEME_SCRIPT : '',
    APPLY_DEFAULTS_SCRIPT,
    ...(editorStarted ? { EDITOR_STARTED: editorStarted } : {}),
  };

  if (addWakatime) {
    try {
      await run(sandbox, INSTALL_WAKATIME_THEN_SET_UP, {
        step: 'install extension',
        env: { ...env, SET_UP_EDITOR, WAKATIME_EXTENSION },
      });
    } catch (err) {
      logger.error(`Failed to install extension ${WAKATIME_EXTENSION}`, { err });
    }
    return;
  }

  try {
    await startCommand(sandbox, {
      cmd: 'bash',
      args: ['-lc', editorStarted ? `${WAIT_FOR_EDITOR_START}\n${SET_UP_EDITOR}` : SET_UP_EDITOR],
      env,
    });
  } catch (err) {
    logger.error('Failed to start setting up the editor', { err });
  }
};

const sanitizeHackatimeKey = (apiKey) => (apiKey || '').replace(/[^a-zA-Z0-9\-_]/g, '');

export const ensureHackatime = async (sandbox, apiKey, machine = '') => {
  const key = sanitizeHackatimeKey(apiKey);
  if (!key) {
    return;
  }

  try {
    await run(
      sandbox,
      [
        '(',
        INSTALL_TERMINAL_WAKATIME,
        ') || exit 1',
        `FILE="$HOME/.wakatime.cfg"; [ -f "$FILE" ] || printf "[settings]\\napi_url = %s\\n" "$URL" > "$FILE"; ${SET_HACKATIME_KEY}; ${TAG_HACKATIME_HOSTNAME}; chmod 600 "$FILE"`,
      ].join('\n'),
      {
        step: 'set up Hackatime',
        env: {
          TERMINAL_WAKATIME_VERSION: TERMINAL_WAKATIME.version,
          TERMINAL_WAKATIME_SHA256: TERMINAL_WAKATIME.sha256,
          WAKATIME_CLI_VERSION: WAKATIME_CLI.version,
          WAKATIME_CLI_SHA256: WAKATIME_CLI.sha256,
          MACHINE: machine,
          KEY: key,
          URL: HACKATIME_API_URL,
        },
      },
    );
  } catch (err) {
    logger.error('Failed to set up Hackatime', { err });
  }
};

const INSTALL_CODE_SERVER = fs.readFileSync(
  new URL('../../../space-runtime/images/code-server/install-code-server.sh', import.meta.url),
  'utf8',
);

const INSTALL_TERMINAL_WAKATIME = fs.readFileSync(
  new URL('../../../space-runtime/images/code-server/install-terminal-wakatime.sh', import.meta.url),
  'utf8',
);

const installCodeServer = (sandbox) =>
  run(sandbox, INSTALL_CODE_SERVER, {
    step: 'install editor',
    sudo: true,
    env: { CODE_SERVER_VERSION: CODE_SERVER.version, CODE_SERVER_SHA256: CODE_SERVER.sha256 },
  });

const WELCOME_FILE = new URL('../../../space-runtime/images/code-server/in-space.md', import.meta.url);

const createWorkspace = (sandbox, workspacePath) =>
  run(
    sandbox,
    'mkdir -p "$WORKSPACE" || exit 1; [ -e "$WORKSPACE/$FILE" ] || printf "%s" "$CONTENT" > "$WORKSPACE/$FILE" || echo "couldn\'t write $FILE" >&2',
    {
      step: 'create folder',
      env: { WORKSPACE: workspacePath, FILE: 'README.md', CONTENT: fs.readFileSync(WELCOME_FILE, 'utf8') },
    },
  );

const cloneAttempt = (sandbox, { repoUrl, workspacePath, token = null, sudo = false }) =>
  run(sandbox, 'mkdir -p "$WORKSPACE" && git clone --quiet -- "$REPO" "$WORKSPACE"', {
    sudo,
    env: {
      REPO: repoUrl,
      WORKSPACE: workspacePath,
      GIT_TERMINAL_PROMPT: '0',
      ...(token
        ? {
            GIT_CONFIG_COUNT: '1',
            GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
            GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`,
          }
        : {}),
    },
    timeoutMs: 5 * MINUTE,
  });

const CLONE_FAILED = "Couldn't copy that repo. Check that the link is right and the repo is public.";

const cloneRepo = async (sandbox, { repoUrl, workspacePath, token = null, sudo = false }) => {
  try {
    await cloneAttempt(sandbox, { repoUrl, workspacePath, sudo });
    return;
  } catch (err) {
    if (gotNoAnswer(err)) throw err;
    if (!token) {
      logger.error(`Failed to clone ${repoUrl}`, { err });
      throw new BadRequest(CLONE_FAILED, { cause: err });
    }
  }
  try {
    await cloneAttempt(sandbox, { repoUrl, workspacePath, token, sudo });
  } catch (err) {
    if (gotNoAnswer(err)) throw err;
    logger.error(`Failed to clone ${repoUrl}`, { err });
    throw new BadRequest(CLONE_FAILED, { cause: err });
  }
};

export const setupCodeServer = async (
  sandbox,
  { workspacePath, hackatimeApiKey, hackatimeMachine = '', repoUrl = null, cloneToken = null },
) => {
  await Promise.all([
    repoUrl
      ? timeStep('copy repo', () => cloneRepo(sandbox, { repoUrl, workspacePath, token: cloneToken }))
      : createWorkspace(sandbox, workspacePath),
    ensureHackatime(sandbox, hackatimeApiKey, hackatimeMachine),
  ]);
};

const SIGN_IN_GITHUB = [
  'set -e',
  'if command -v gh >/dev/null 2>&1; then',
  '  mkdir -p "$HOME/.config/gh"',
  `  ( umask 077; printf 'github.com:\\n    users:\\n        %s:\\n            oauth_token: %s\\n    git_protocol: https\\n    oauth_token: %s\\n    user: %s\\n' "$GITHUB_LOGIN" "$GITHUB_LOGIN_TOKEN" "$GITHUB_LOGIN_TOKEN" "$GITHUB_LOGIN" > "$HOME/.config/gh/hosts.yml" )`,
  '  gh auth setup-git --hostname github.com',
  'else',
  '  git config --global credential.https://github.com.helper store',
  `  ( umask 077; printf 'https://x-access-token:%s@github.com\\n' "$GITHUB_LOGIN_TOKEN" > "$HOME/.git-credentials" )`,
  'fi',
  'git config --global user.name "$GIT_NAME"',
  'git config --global user.email "$GIT_EMAIL"',
].join('\n');

const SIGN_OUT_GITHUB = [
  'gh auth logout --hostname github.com --no-revoke >/dev/null 2>&1 || gh auth logout --hostname github.com >/dev/null 2>&1 || true',
  'rm -f "$HOME/.git-credentials"',
  'git config --global --unset-all credential.https://github.com.helper >/dev/null 2>&1 || true',
].join('\n');

const inDesktopApp = (script) =>
  [
    'as_desktop_user() {',
    `  if command -v docker >/dev/null 2>&1 && docker inspect ${GUI_CONTAINER} >/dev/null 2>&1; then`,
    `    docker exec -i -u abc -e HOME=/config -e GITHUB_LOGIN_TOKEN -e GITHUB_LOGIN -e GIT_NAME -e GIT_EMAIL ${GUI_CONTAINER} bash -s`,
    '  else',
    '    sudo -u abc --preserve-env=GITHUB_LOGIN_TOKEN,GITHUB_LOGIN,GIT_NAME,GIT_EMAIL HOME=/config bash -s',
    '  fi',
    '}',
    "as_desktop_user <<'SPACES_SCRIPT'",
    script,
    'SPACES_SCRIPT',
  ].join('\n');

export const STARTUP_SCRIPT_TIMEOUT_SECONDS = 600;

const RUN_STARTUP_SCRIPT = [
  'script="$HOME/.spaces/startup.sh"',
  '[ -f "$script" ] || exit 0',
  'cd "$HOME" || exit 0',
  `{ echo "Started $(date -u '+%Y-%m-%d %H:%M:%S UTC')"; timeout ${STARTUP_SCRIPT_TIMEOUT_SECONDS} bash "$script" </dev/null; echo "Finished with exit code $?"; } > "$HOME/.spaces/startup.log" 2>&1`,
].join('\n');

export const runStartupScript = async (sandbox, { desktop = false } = {}) => {
  try {
    await startCommand(sandbox, {
      cmd: 'bash',
      args: ['-lc', desktop ? inDesktopApp(RUN_STARTUP_SCRIPT) : RUN_STARTUP_SCRIPT],
      sudo: desktop,
    });
  } catch (err) {
    logger.error('Failed to start the startup script', { err });
  }
};

const lastOutputLine = (err, secret) => {
  const line = String(err?.output ?? '')
    .split('\n')
    .map((text) => text.trim())
    .filter(Boolean)
    .at(-1);
  if (!line) return null;
  return (secret ? line.split(secret).join('[token]') : line)
    .replace(/gh[opsur]_[A-Za-z0-9_]+/g, '[token]')
    .slice(0, 300);
};

export const signInGithub = async (sandbox, { token, login, id, name }, { desktop = false } = {}) => {
  try {
    await run(sandbox, desktop ? inDesktopApp(SIGN_IN_GITHUB) : SIGN_IN_GITHUB, {
      sudo: desktop,
      env: {
        GITHUB_LOGIN_TOKEN: token,
        GITHUB_LOGIN: login,
        GIT_NAME: name || login,
        GIT_EMAIL: `${id}+${login}@users.noreply.github.com`,
      },
    });
    return true;
  } catch (err) {
    logger.error('Failed to sign the space in to GitHub', {
      error: err.message.split('\n')[0],
      exitCode: err.exitCode ?? null,
      output: lastOutputLine(err, token),
    });
    return false;
  }
};

export const signOutGithub = async (sandbox, { desktop = false } = {}) => {
  try {
    await run(sandbox, desktop ? inDesktopApp(SIGN_OUT_GITHUB) : SIGN_OUT_GITHUB, { sudo: desktop });
    return true;
  } catch (err) {
    logger.error('Failed to sign the space out of GitHub', {
      error: err.message.split('\n')[0],
      exitCode: err.exitCode ?? null,
      output: lastOutputLine(err),
    });
    return false;
  }
};

const SIGN_OUT_BROWSER = [
  'request="$HOME/.sign-out-browser"',
  'touch "$request" || exit 1',
  'for i in $(seq 1 60); do [ -e "$request" ] || exit 0; pkill -KILL -x chromium; sleep 0.5; done',
  'exit 1',
].join('\n');

export const signOutBrowser = async (sandbox) => {
  try {
    await run(sandbox, inDesktopApp(SIGN_OUT_BROWSER), { sudo: true });
    return true;
  } catch (err) {
    logger.error("Failed to sign the space's browser out", {
      error: err.message.split('\n')[0],
      exitCode: err.exitCode ?? null,
      output: lastOutputLine(err),
    });
    return false;
  }
};

const DASHBOARD_URL = config.frontendUrl || 'https://spaces.hackclub.com';
const CODE_SERVER_INTERNAL_PORT = CODE_SERVER_PORT + 1;

const spaceLoginChecks = (port, { onceStarted = false } = {}) => [
  waitUntil(
    `${onceStarted ? '[ -e "$LOGIN_STARTED" ] && ' : ''}curl -fs -o /dev/null http://127.0.0.1:${port}/healthz`,
    { seconds: 60, failure: "the space login didn't start", exitCode: 4 },
  ),
  `[ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:${port}/)" = 401 ] || { echo "the space answered without a login"; exit 2; }`,
  `[ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${port}/__spaces/enter?ticket=$SPACE_TICKET")" = 302 ] || { echo "the space login rejected the pass from Spaces"; exit 3; }`,
];

const STOP_OLD_SERVER =
  'pkill -f "$OLD_PROCESS" || true; for i in $(seq 1 50); do pgrep -f "$OLD_PROCESS" >/dev/null || break; sleep 0.1; done';

const startedFile = (app) => `/dev/shm/spaces-${app}-${crypto.randomUUID()}`;

const MARK_STARTED = 'touch "$STARTED"; unset STARTED';

const launch = (sandbox, { prepare = [], oldProcess, exec, env = {}, started = null }) =>
  startCommand(sandbox, {
    cmd: 'bash',
    args: ['-c', [...prepare, STOP_OLD_SERVER, ...(started ? [MARK_STARTED] : []), exec].join('\n')],
    env: { ...env, ...(started ? { STARTED: started } : {}), OLD_PROCESS: oldProcess },
  });

const launchNodeServer = (sandbox, server, { prepare = [], env = {}, started = null } = {}) =>
  launch(sandbox, {
    prepare,
    started,
    oldProcess: server,
    exec: 'server=$SERVER; unset OLD_PROCESS SERVER; exec node "$server"',
    env: { ...env, SERVER: server },
  });

const WAIT_FOR_SPACE_LOGIN = [
  'for i in $(seq 1 1200); do [ "$(cat "$LOGIN_DIR/VERSION" 2>/dev/null)" = "$LOGIN_VERSION" ] && break; [ "$i" = 1200 ] && exit 1; sleep 0.1; done',
  'unset LOGIN_DIR LOGIN_VERSION',
];

const launchSpaceLogin = (
  sandbox,
  { port, targetPort, secret, upstreamBasicAuth, unpackZips = false, started = null },
  waitForVersion = null,
) =>
  launchNodeServer(sandbox, `${DESKTOP_APP_DIR}/app/server.mjs`, {
    started,
    prepare: waitForVersion ? WAIT_FOR_SPACE_LOGIN : [],
    env: {
      ...(waitForVersion ? { LOGIN_DIR: DESKTOP_APP_DIR, LOGIN_VERSION: waitForVersion } : {}),
      PORT: String(port),
      TARGET_PORT: String(targetPort),
      SPACE_PASSWORD: secret,
      DESKTOP_USERNAME: GUI_USERNAME,
      UPSTREAM_BASIC_AUTH: upstreamBasicAuth ? '1' : '0',
      UNPACK_DIR: unpackZips ? GUI_CONFIG_PATH : '',
      DASHBOARD_URL,
      ...ACTIVITY_ENV,
    },
  });

const CHECK_LIMIT_MS = EDITOR_INSTALL_LIMIT_SECONDS * 1000 + 2 * MINUTE;

const CHECK_CODE_SERVER = [
  WAIT_FOR_EDITOR_INSTALL,
  waitUntil(`[ -e "$EDITOR_STARTED" ] && curl -fs -o /dev/null http://127.0.0.1:${CODE_SERVER_INTERNAL_PORT}/healthz`, {
    seconds: 60,
    failure: "the editor didn't start",
  }),
  ...spaceLoginChecks(CODE_SERVER_PORT, { onceStarted: true }),
].join('\n');

/**
 * @param {any} sandbox
 * @param {{ password: string, workspacePath: string, setUp?: { extensions?: string, theme?: any, addWakatime?: boolean } | null }} options
 */
export const startCodeServer = async (sandbox, { password, workspacePath, setUp = null }) => {
  const editorStarted = startedFile('editor');
  const loginStarted = startedFile('login');

  await Promise.all([
    installCodeServer(sandbox),
    launch(sandbox, {
      prepare: [WAIT_FOR_EDITOR_INSTALL, 'mkdir -p "$WORKSPACE" || exit 1'],
      oldProcess: '^/usr/lib/code-server/',
      started: editorStarted,
      exec: `workspace=$WORKSPACE; unset OLD_PROCESS WORKSPACE; exec code-server --bind-addr 127.0.0.1:${CODE_SERVER_INTERNAL_PORT} --auth none --disable-telemetry --disable-update-check --ignore-last-opened "$workspace"`,
      env: { WORKSPACE: workspacePath, VSCODE_PROXY_URI: './preview/{{port}}/' },
    }),
    startSpaceLogin(sandbox, {
      port: CODE_SERVER_PORT,
      targetPort: CODE_SERVER_INTERNAL_PORT,
      secret: password,
      upstreamBasicAuth: false,
      started: loginStarted,
    }),
    run(sandbox, CHECK_CODE_SERVER, {
      step: 'wait for app',
      env: {
        SPACE_TICKET: createSpaceTicket(password, { ttlMs: CHECK_LIMIT_MS }),
        EDITOR_STARTED: editorStarted,
        LOGIN_STARTED: loginStarted,
      },
      timeoutMs: CHECK_LIMIT_MS,
    }),
    setUp && setUpEditor(sandbox, { ...setUp, editorStarted }),
  ]);

  return sandbox.domain(CODE_SERVER_PORT);
};

export const GUI_PORT = 3000;
export const GUI_VCPUS = 2;

export const matchVcpus = async (sandbox, vcpus) => {
  if (!vcpus || sandbox.vcpus === vcpus) return false;
  try {
    await sandbox.update({ resources: { vcpus } }, { signal: limitedTo(UPDATE_LIMIT_MS) });
    return true;
  } catch (err) {
    logger.error(`Failed to resize ${sandbox.name} to ${vcpus} vCPUs`, { err });
    return false;
  }
};
export const GUI_USERNAME = 'abc';
export const GUI_CONFIG_PATH = `${SANDBOX_ROOT}/config`;
const GUI_CONTAINER = 'space-app';

const START_DOCKER = [
  'pgrep -x containerd >/dev/null || (containerd >/var/log/containerd.log 2>&1 &)',
  'for i in $(seq 1 40); do [ -S /run/containerd/containerd.sock ] && break; sleep 0.25; done',
  'pgrep -x dockerd >/dev/null || (dockerd --containerd=/run/containerd/containerd.sock >/var/log/dockerd.log 2>&1 &)',
  'for i in $(seq 1 60); do docker info >/dev/null 2>&1 && exit 0; sleep 1; done',
  'exit 1',
].join('; ');

const SET_UP_GUI = [
  'command -v dockerd >/dev/null 2>&1 || (apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq docker.io) || exit 1',
  `(${START_DOCKER}) || { echo "docker didn't start"; exit 1; }`,
  '(docker image inspect "$IMAGE" >/dev/null 2>&1 && exit 0; for attempt in 1 2 3 4 5; do docker pull -q "$IMAGE" && exit 0; sleep $((attempt * 5)); done; exit 1) || { echo "couldn\'t pull $IMAGE"; exit 1; }',
  'mkdir -p "$CONFIG" && chown 1000:1000 "$CONFIG" || exit 1',
  '[ -z "$TAG" ] || docker image inspect "$TAG" >/dev/null 2>&1 || { dir=$(mktemp -d) && printf "%s" "$DOCKERFILE" > "$dir/Dockerfile" && docker build -q -t "$TAG" "$dir" >/dev/null && rm -rf "$dir"; } || { echo "couldn\'t build $TAG"; exit 1; }',
].join('\n');

const GODOT_PROJECT_LIST = `${GUI_CONFIG_PATH}/.local/share/godot/projects.cfg`;

const FINISH_GODOT_CLONE = [
  'set -e',
  'grep -qxF "**/addons/spaces_uploads/" "$REPO/.git/info/exclude" 2>/dev/null || printf "\\n%s\\n%s\\n" "**/addons/spaces_uploads/" "**/addons/godot_super-wakatime/" >> "$REPO/.git/info/exclude"',
  'project=$(find "$REPO" -maxdepth 3 -name .git -prune -o -name project.godot -print | head -n 1)',
  'if [ -n "$project" ]; then',
  '  dir=${project%/project.godot}',
  '  entry="/config${dir#"$CONFIG"}"',
  '  mkdir -p "$(dirname "$LIST")"',
  '  grep -qxF "[$entry]" "$LIST" 2>/dev/null || printf "[%s]\\n\\nfavorite=false\\n\\n" "$entry" >> "$LIST"',
  'fi',
  'chown -R 1000:1000 "$REPO"',
  '[ ! -d "$CONFIG/.local" ] || chown -R 1000:1000 "$CONFIG/.local"',
].join('\n');

export const cloneGodotProject = async (sandbox, { repoUrl, folder, token = null }) => {
  const repoPath = `${GUI_CONFIG_PATH}/${folder}`;
  await cloneRepo(sandbox, { repoUrl, workspacePath: repoPath, token, sudo: true });
  await run(sandbox, FINISH_GODOT_CLONE, {
    sudo: true,
    env: { REPO: repoPath, CONFIG: GUI_CONFIG_PATH, LIST: GODOT_PROJECT_LIST },
  });
};

export const setupGuiApp = async (sandbox, { image, build }) => {
  await run(sandbox, SET_UP_GUI, {
    sudo: true,
    env: { IMAGE: image, CONFIG: GUI_CONFIG_PATH, TAG: build?.tag ?? '', DOCKERFILE: build?.dockerfile ?? '' },
    timeoutMs: 20 * MINUTE,
  });
  return build?.tag ?? image;
};

export const UPDATE_READY_FILE = '/tmp/spaces-update-ready';

export const imageRepo = (reference) => {
  const name = String(reference).split('@')[0];
  const slash = name.lastIndexOf('/');
  const colon = name.lastIndexOf(':');
  return colon > slash ? name.slice(0, colon) : name;
};

const PICK_GUI_IMAGE = [
  'command -v dockerd >/dev/null 2>&1 || { echo missing; exit 0; }',
  `(${START_DOCKER}) || { echo "docker didn't start"; exit 1; }`,
  'if docker image inspect "$TARGET" >/dev/null 2>&1; then echo "current $TARGET"; exit 0; fi',
  'old=$(docker images --format "{{.ID}}" "$REPO" | head -n 1)',
  '[ -n "$old" ] && { echo "outdated $old"; exit 0; }',
  'echo missing',
].join('\n');

const UPDATE_GUI_IMAGE = [
  'exec >/tmp/spaces-update.log 2>&1',
  'io=""; command -v ionice >/dev/null 2>&1 && io="ionice -c 3"',
  `flock -n /tmp/spaces-update.lock $io nice -n 19 bash -c "$SETUP_SCRIPT" && docker image inspect "$TARGET" >/dev/null 2>&1 && printf "%s" "$TARGET" > ${UPDATE_READY_FILE}`,
].join('\n');

const REMOVE_OLD_IMAGES = [
  `rm -f ${UPDATE_READY_FILE}`,
  'keep=$(docker image inspect --format "{{.Id}}" "$TARGET" 2>/dev/null) || exit 0',
  'for id in $(docker images --no-trunc --format "{{.ID}}" "$REPO"); do [ "$id" = "$keep" ] || docker rmi "$id" >/dev/null 2>&1 || true; done',
].join('\n');

const guiImageEnv = ({ image, build }) => ({
  IMAGE: image,
  CONFIG: GUI_CONFIG_PATH,
  TAG: build?.tag ?? '',
  DOCKERFILE: build?.dockerfile ?? '',
  TARGET: build?.tag ?? image,
  REPO: imageRepo(build?.tag ?? image),
});

export const pickGuiImage = async (sandbox, { image, build }) => {
  const output = await run(sandbox, PICK_GUI_IMAGE, {
    sudo: true,
    env: guiImageEnv({ image, build }),
    timeoutMs: 2 * MINUTE,
  });
  const [state, reference] = output.trim().split(/\s+/);
  if (state === 'current' || state === 'outdated') return { state, runImage: reference };
  return { state: 'missing', runImage: await setupGuiApp(sandbox, { image, build }) };
};

const runDetached = async (sandbox, script, env, label) => {
  try {
    await startCommand(sandbox, { cmd: 'bash', args: ['-c', script], env, sudo: true });
  } catch (err) {
    logger.error(`Failed to start ${label}`, { err });
  }
};

export const updateGuiImageLater = (sandbox, config) =>
  runDetached(
    sandbox,
    UPDATE_GUI_IMAGE,
    { ...guiImageEnv(config), SETUP_SCRIPT: SET_UP_GUI },
    'the background app update',
  );

export const removeOldGuiImages = (sandbox, config) =>
  runDetached(sandbox, REMOVE_OLD_IMAGES, guiImageEnv(config), 'removing old app images');

const HACKATIME_API_URL = 'https://hackatime.hackclub.com/api/hackatime/v1';
const HOME_WAKATIME_CONFIG = '/vercel/.wakatime.cfg';

export const writeHackatimeConfig = async (sandbox, apiKey, machine = '', { inHome = false } = {}) => {
  const key = sanitizeHackatimeKey(apiKey);
  const write =
    'rm -f "$FILE" && printf "[settings]\\napi_url = %s\\n" "$URL" > "$FILE" && { [ -z "$KEY" ] || printf "api_key = %s\\n" "$KEY" >> "$FILE"; } && printf "heartbeat_rate_limit_seconds = 30\\n" >> "$FILE"';
  const owner = inHome ? '' : 'chown -h 1000:1000 "$FILE" && ';
  const folder = inHome ? '' : 'mkdir -p "$(dirname "$FILE")" && ';

  try {
    await run(
      sandbox,
      `${folder}{ [ ! -L "$FILE" ] || rm -f "$FILE"; } && ${key ? write : `{ [ -e "$FILE" ] || { ${write}; }; }`} && ${TAG_HACKATIME_HOSTNAME} && ${owner}chmod 600 "$FILE"`,
      {
        sudo: !inHome,
        env: {
          FILE: inHome ? HOME_WAKATIME_CONFIG : `${GUI_CONFIG_PATH}/.wakatime.cfg`,
          URL: HACKATIME_API_URL,
          KEY: key,
          MACHINE: machine,
        },
      },
    );
  } catch (err) {
    logger.error('Failed to set up Hackatime', { err });
  }
};

export const clearHackatimeKey = async (sandbox, { desktop = false } = {}) => {
  const files = desktop ? '"$CONFIG/.wakatime.cfg"' : '"$HOME/.wakatime.cfg" "$HOME_CONFIG"';
  try {
    await run(
      sandbox,
      `for f in ${files}; do if [ -L "$f" ]; then rm -f "$f" || exit 1; elif [ -f "$f" ]; then sed -i "/^[[:space:]]*api_key[[:space:]]*=/d" "$f" || exit 1; fi; done`,
      { sudo: desktop, env: { CONFIG: GUI_CONFIG_PATH, HOME_CONFIG: HOME_WAKATIME_CONFIG } },
    );
    return true;
  } catch (err) {
    logger.error('Failed to remove the Hackatime key from the space', { error: err.message.split('\n')[0] });
    return false;
  }
};

const LOVE_APP_DIR = '/opt/spaces-love';
const DESKTOP_APP_DIR = '/opt/spaces-desktop';
const DESKTOP_TARGET_PORT = 3001;
const RUNTIME_STAGE_DIR = '/tmp/spaces-runtime';

const DESKTOP_APP_FILES = new URL('../../../space-runtime/desktop/', import.meta.url);
const LOVE_APP_FILES = new URL('../../../space-runtime/love/', import.meta.url);
const CUPID_FILES = new URL('../../../web/public/love/', import.meta.url);
const SHARED_APP_FILES = new URL('../../../space-runtime/shared/', import.meta.url);

const DESKTOP_APP_SOURCES = [
  [DESKTOP_APP_FILES, 'app'],
  [SHARED_APP_FILES, 'shared'],
];
const LOVE_APP_SOURCES = [
  [LOVE_APP_FILES, 'app'],
  [SHARED_APP_FILES, 'shared'],
  [CUPID_FILES, 'cupid'],
];

const readRuntimeFiles = (root, prefix) => {
  const base = fileURLToPath(root);
  return fs
    .readdirSync(base, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const full = path.join(entry.parentPath, entry.name);
      return {
        path: `${prefix}/${path.relative(base, full).split(path.sep).join('/')}`,
        content: fs.readFileSync(full),
      };
    });
};

const runtimeBundles = new Map();

const runtimeBundle = (sources) => {
  if (!runtimeBundles.has(sources)) {
    const files = sources
      .flatMap(([root, prefix]) => readRuntimeFiles(root, prefix))
      .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    const hash = crypto.createHash('sha256');
    for (const file of files) {
      hash.update(`${file.path}\0`).update(file.content).update('\0');
    }
    runtimeBundles.set(sources, { files, version: hash.digest('hex') });
  }
  return runtimeBundles.get(sources);
};

const succeeds = async (sandbox, command) => {
  const { exitCode } = await runBounded(sandbox, command, { timeoutMs: 5 * MINUTE, keep: 1024 });
  return exitCode === 0;
};

const runtimeIsCurrent = (sandbox, dir, version) =>
  succeeds(sandbox, {
    cmd: 'bash',
    args: ['-c', '[ "$(cat "$DIR/VERSION" 2>/dev/null)" = "$VERSION" ]'],
    env: { DIR: dir, VERSION: version },
  });

const STAGE_RUNTIME_DIRS =
  '[ -n "$STAGE" ] || { echo "the runtime folder is missing"; exit 1; }; rm -rf "$STAGE" && printf "%s\\n" "$DIRS" | while IFS= read -r dir; do mkdir -p "$STAGE/$dir"; done';

const INSTALL_RUNTIME = [
  'set -e',
  '[ -n "$DIR" ] && [ -n "$STAGE" ] || { echo "the runtime folders are missing"; exit 1; }',
  'trap \'rm -rf "$STAGE"\' EXIT',
  'rm -rf "$DIR.new" && mkdir -p "$DIR.new"',
  'cp -R "$STAGE"/. "$DIR.new"/',
];

const FINISH_RUNTIME = [
  'chmod -R a+rX "$DIR.new" && printf "%s" "$VERSION" > "$DIR.new/VERSION"',
  'rm -rf "$DIR" && mv "$DIR.new" "$DIR"',
];

const ADD_WAKATIME_CLI = [
  'tmp="$DIR.new/.wakatime" && mkdir -p "$tmp"',
  'curl -fsSL --retry 3 --retry-all-errors -o "$tmp/wakatime.zip" "https://github.com/wakatime/wakatime-cli/releases/download/$WAKATIME_VERSION/wakatime-cli-linux-amd64.zip"',
  'echo "$WAKATIME_SHA256  $tmp/wakatime.zip" | sha256sum -c --quiet -',
  '{ unzip -q -o "$tmp/wakatime.zip" -d "$tmp" 2>/dev/null || python3 -m zipfile -e "$tmp/wakatime.zip" "$tmp"; }',
  'mv "$tmp/wakatime-cli-linux-amd64" "$DIR.new/wakatime-cli" && rm -rf "$tmp"',
  'chmod 755 "$DIR.new/wakatime-cli"',
];

const WRITE_LIMIT_MS = 45 * 1000;

const installRuntime = async (sandbox, { dir, sources, steps = [], env = {}, versionSuffix = '' }) => {
  const bundle = runtimeBundle(sources);
  const version = `${bundle.version}${versionSuffix}`;
  if (await runtimeIsCurrent(sandbox, dir, version)) return;

  const stage = `${RUNTIME_STAGE_DIR}${dir}`;
  const dirs = [...new Set(bundle.files.map((file) => path.posix.dirname(file.path)))];
  await run(sandbox, STAGE_RUNTIME_DIRS, { env: { STAGE: stage, DIRS: dirs.join('\n') } });
  await answerWithin(limitedTo(WRITE_LIMIT_MS), (signal) =>
    sandbox.writeFiles(
      bundle.files.map((file) => ({ path: `${stage}/${file.path}`, content: file.content })),
      { signal },
    ),
  );
  await run(sandbox, [...INSTALL_RUNTIME, ...steps, ...FINISH_RUNTIME].join('\n'), {
    sudo: true,
    env: { ...env, DIR: dir, STAGE: stage, VERSION: version },
    timeoutMs: 5 * MINUTE,
  });
};

const installedApp = (sandbox, dir) =>
  succeeds(sandbox, { cmd: 'test', args: ['-f', `${dir}/app/server.mjs`] }).catch(() => false);

const INSTALL_SPACE_LOGIN = [
  'set -eo pipefail',
  '[ -n "$DIR" ] && [ -n "$VERSION" ] || { echo "the space login folder is missing"; exit 1; }',
  '[ "$(cat "$DIR/VERSION" 2>/dev/null)" != "$VERSION" ] || exit 0',
  'trap \'rm -rf "$DIR.new"\' EXIT',
  'rm -rf "$DIR.new"',
  'while read -r file content; do mkdir -p "$DIR.new/$(dirname "$file")"; printf "%s" "$content" | base64 -d | gunzip > "$DIR.new/$file"; done <<< "$FILES"',
  ...FINISH_RUNTIME,
].join('\n');

const packed = ({ files }) =>
  files.map(({ path: file, content }) => `${file} ${gzipSync(content).toString('base64')}`).join('\n');

const installSpaceLogin = (sandbox, bundle) =>
  timeStep('install space login', () =>
    run(sandbox, INSTALL_SPACE_LOGIN, {
      sudo: true,
      login: false,
      env: { DIR: DESKTOP_APP_DIR, VERSION: bundle.version, FILES: packed(bundle) },
    }),
  );

const startSpaceLogin = async (sandbox, options) => {
  const bundle = runtimeBundle(DESKTOP_APP_SOURCES);
  const installing = installSpaceLogin(sandbox, bundle).then(
    () => null,
    (err) => err,
  );
  await launchSpaceLogin(sandbox, options, bundle.version);
  const err = await installing;
  if (!err) return;
  if (!(await installedApp(sandbox, DESKTOP_APP_DIR))) throw err;
  logger.error('Failed to update the desktop login, using the installed one', { err });
  await launchSpaceLogin(sandbox, options);
};

const installLoveApp = async (sandbox) => {
  try {
    await installRuntime(sandbox, {
      dir: LOVE_APP_DIR,
      sources: LOVE_APP_SOURCES,
      steps: ADD_WAKATIME_CLI,
      env: { WAKATIME_VERSION: WAKATIME_CLI.version, WAKATIME_SHA256: WAKATIME_CLI.sha256 },
      versionSuffix: `+wakatime-${WAKATIME_CLI.version}`,
    });
  } catch (err) {
    if (!(await installedApp(sandbox, LOVE_APP_DIR))) throw err;
    logger.error('Failed to update the LÖVE editor, using the installed one', { err });
  }
};

export const startLoveApp = async (sandbox, { password, dataPath, firstProjectName, alongside = null }) => {
  await Promise.all([timeStep('install LÖVE editor', () => installLoveApp(sandbox)), alongside]);

  await launchNodeServer(sandbox, `${LOVE_APP_DIR}/app/server.mjs`, {
    prepare: ['mkdir -p "$DATA_DIR" || exit 1'],
    env: {
      PORT: String(CODE_SERVER_PORT),
      SPACE_PASSWORD: password,
      CUPID_DIR: `${LOVE_APP_DIR}/cupid`,
      DATA_DIR: dataPath,
      WAKATIME_CLI: `${LOVE_APP_DIR}/wakatime-cli`,
      WAKATIME_CONFIG: HOME_WAKATIME_CONFIG,
      FIRST_PROJECT_NAME: firstProjectName || '',
      DASHBOARD_URL,
      ...ACTIVITY_ENV,
    },
  });

  await run(sandbox, spaceLoginChecks(CODE_SERVER_PORT).join('; '), {
    step: 'wait for app',
    env: { SPACE_TICKET: createSpaceTicket(password) },
    timeoutMs: 2 * MINUTE,
  });

  return sandbox.domain(CODE_SERVER_PORT);
};

const STOP_DOCKER = [
  'pkill -x dockerd',
  'for i in $(seq 1 60); do pgrep -x dockerd >/dev/null || break; sleep 0.5; done',
  'pkill -x containerd',
  'for i in $(seq 1 60); do pgrep -x containerd >/dev/null || break; sleep 0.5; done',
  'sync',
].join('; ');

const imageVersion = async (sandbox, image) => {
  try {
    const output = await run(sandbox, 'docker image inspect --format "{{json .Config.Labels}}" "$IMAGE"', {
      sudo: true,
      env: { IMAGE: image },
    });
    const labels = JSON.parse(output.trim() || '{}') ?? {};
    const version = labels['org.opencontainers.image.version'] || labels.build_version?.match(/version:-\s*(\S+)/)?.[1];
    return version ? String(version).slice(0, 100) : null;
  } catch (err) {
    logger.error(`Failed to read the version of ${image}`, { err });
    return null;
  }
};

const TEMPLATE_CLEAN_UP_LIMIT_MS = 15 * 1000;

export const buildTemplateSnapshot = async (type, { image, build, vcpus }, region) => {
  let sandbox = null;

  try {
    return await runWithin(TEMPLATE_BUILD_LIMIT_MS, async () => {
      sandbox = await createMachine({
        name: `spaces-template-${type}-${region}-${Date.now()}`,
        image: SANDBOX_IMAGE,
        region,
        timeout: 30 * MINUTE,
        resources: { vcpus: vcpus ?? GUI_VCPUS },
        persistent: false,
        tags: { app: 'spaces-template' },
      });
      const runImage = await setupGuiApp(sandbox, { image, build });
      const version = await imageVersion(sandbox, runImage);
      await run(sandbox, STOP_DOCKER, { sudo: true, timeoutMs: 2 * MINUTE });
      const snapshot = await answerWithin(limitedTo(TEMPLATE_BUILD_LIMIT_MS), (signal) =>
        sandbox.snapshot({ expiration: 0, signal }),
      );
      return { snapshotId: snapshot.snapshotId, sizeBytes: snapshot.sizeBytes, version };
    });
  } catch (err) {
    if (!gotNoAnswer(err)) throw err;
    throw new ServiceUnavailable(
      `Vercel took too long, so the ${type} template in ${region} was not rebuilt. Try again in a few minutes.`,
      { cause: err },
    );
  } finally {
    if (sandbox) {
      await deleteSandbox(sandbox, { limitMs: TEMPLATE_CLEAN_UP_LIMIT_MS }).catch((err) => {
        logger.error(`Failed to clean up template sandbox for ${type}`, { err });
      });
    }
  }
};

const SNAPSHOT_REMOVE_LIMIT_MS = 15 * 1000;

export const deleteSnapshot = async (snapshotId) => {
  try {
    await answerWithin(limitedTo(SNAPSHOT_REMOVE_LIMIT_MS), async (signal) => {
      const { Snapshot } = await sandboxSdk();
      const snapshot = await Snapshot.get({ ...credentials(), snapshotId, signal });
      await snapshot.delete({ signal });
    });
  } catch (err) {
    if (err?.response?.status !== 404) {
      throw err;
    }
  }
};

const GUI_STREAM_ENV = {
  SELKIES_USE_CSS_SCALING: 'true|locked',
  SELKIES_FRAMERATE: '30',
  SELKIES_VIDEO_STREAMING_MODE: 'false',
  SELKIES_USE_PAINT_OVER_QUALITY: 'true',
};

export const IMAGE_DESKTOP_CONFIG = '/config';
const DESKTOP_DRIVE_MAX_BYTES = 10 * 1024 ** 3;

const notFound = (err) => err?.response?.status === 404 || err?.status === 404 || err?.statusCode === 404;

const DRIVE_LIMIT_MS = 30 * 1000;

/**
 * @param {{ name: string, region: string, signal?: AbortSignal, triesLeft?: number }} options
 */
const openDrive = async ({ name, region, signal, triesLeft = 1 }) => {
  const limit = limitedTo(DRIVE_LIMIT_MS, signal);
  try {
    return await answerWithin(limit, async () => {
      const { Drive } = await drivesSdk();
      return Drive.getOrCreate({ ...credentials(), name, region, maxSize: DESKTOP_DRIVE_MAX_BYTES, signal: limit });
    });
  } catch (err) {
    if (!limit.aborted || triesLeft === 0) throw err;
    logger.warn(`Opening drive ${name} got no answer, trying again`, { afterMs: DRIVE_LIMIT_MS });
    return openDrive({ name, region, signal, triesLeft: triesLeft - 1 });
  }
};

/**
 * @param {string} name
 * @param {{ image: string, driveName: string, region: string, vcpus?: number, signal?: AbortSignal }} options
 */
export const createImageDesktop = async (name, { image, driveName, region, vcpus = GUI_VCPUS, signal }) => {
  const drive = await openDrive({ name: driveName, region, signal });
  const sandbox = await createMachine(
    {
      name,
      image,
      region,
      failoverRegions: [],
      mounts: { [IMAGE_DESKTOP_CONFIG]: drive },
      ports: [GUI_PORT],
      timeout: SESSION_TIMEOUT_MS,
      resources: { vcpus },
      persistent: false,
      tags: { app: 'spaces' },
    },
    { signal },
  );
  await run(
    sandbox,
    `mkdir -p ${SANDBOX_ROOT} && ln -sfn ${IMAGE_DESKTOP_CONFIG} ${GUI_CONFIG_PATH} && chown 1000:1000 ${IMAGE_DESKTOP_CONFIG}`,
    { sudo: true, signal },
  );
  return sandbox;
};

const DRIVE_READ_TIMEOUT_MS = 10 * 1000;

const driveBytesUsed = async (sandbox) => {
  try {
    const { exitCode, stdout } = await runBounded(
      sandbox,
      { cmd: 'bash', args: ['-c', `df -B1 --output=used ${IMAGE_DESKTOP_CONFIG} | tail -n 1`] },
      { timeoutMs: DRIVE_READ_TIMEOUT_MS, keep: 1024 },
    );
    const used = Number.parseInt(stdout, 10);
    return exitCode === 0 && used >= 0 && used <= DESKTOP_DRIVE_MAX_BYTES ? used : null;
  } catch (err) {
    logger.warn(`Failed to measure the drive of ${sandbox.name}`, { err });
    return null;
  }
};

export const STOP_LIMIT_MS = 120 * 1000;

/** @typedef {{ cpuMs: number | null, sentBytes: number | null, receivedBytes: number | null }} RunUsage */

/**
 * @param {any} machine
 * @returns {RunUsage}
 */
export const usageOf = (machine) => ({
  cpuMs: machine?.activeCpuDurationMs ?? machine?.activeCpuUsageMs ?? null,
  sentBytes: machine?.networkTransfer?.egress ?? null,
  receivedBytes: machine?.networkTransfer?.ingress ?? null,
});

/**
 * @param {any} sandbox
 * @param {{ drive_name?: string | null }} space
 * @param {{ limitMs?: number }} [options]
 * @returns {Promise<{ bytes: number | null, usage: RunUsage }>}
 */
export const stopAndMeasure = async (sandbox, space, { limitMs } = {}) => {
  const used = space.drive_name && sandbox.status === 'running' ? await driveBytesUsed(sandbox) : null;
  const stopped = limitMs
    ? await answerWithin(limitedTo(limitMs), (signal) => sandbox.stop({ signal }))
    : await sandbox.stop();
  return { bytes: space.drive_name ? used : (stopped?.snapshot?.sizeBytes ?? null), usage: usageOf(stopped) };
};

const LAST_STOP_LIMIT_MS = 20 * 1000;

/** @returns {Promise<RunUsage | null>} */
export const usageBeforeRemoval = async (sandbox) => {
  if (sandbox.status !== 'running') return usageOf(sandbox);
  try {
    return usageOf(await sandbox.stop({ signal: AbortSignal.timeout(LAST_STOP_LIMIT_MS) }));
  } catch (err) {
    logger.warn(`Failed to read the usage of ${sandbox.name} before removing it`, { err });
    return null;
  }
};

export const deleteDesktopDrive = async (driveName) => {
  if (!driveName) return;
  try {
    await answerWithin(limitedTo(DRIVE_LIMIT_MS), async (signal) => {
      const { Drive } = await drivesSdk();
      const drive = await Drive.get({ ...credentials(), name: driveName, signal });
      await drive.delete({ signal });
    });
  } catch (err) {
    if (!notFound(err)) throw err;
  }
};

export const desktopDriveFiles = async (driveName) => {
  const { Drive } = await drivesSdk();
  return (await Drive.get({ ...credentials(), name: driveName })).fs;
};

const COMMAND_OUTPUT_LIMIT = 16 * 1024;

export const runInSpace = async (sandbox, command, { sudo = false, timeoutMs = MINUTE } = {}) => {
  const { exitCode, stdout, stderr, stopped } = await runBounded(
    sandbox,
    { cmd: 'bash', args: ['-c', command], sudo },
    { timeoutMs, keep: COMMAND_OUTPUT_LIMIT },
  );
  return {
    exitCode,
    stdout,
    stderr: stopped ? lastPart(`${stderr}\n${stopped}`.trim(), COMMAND_OUTPUT_LIMIT) : stderr,
  };
};

const MOVE_MAX_BYTES = 3 * 1024 ** 3;
const MOVE_TARGET = '/mnt/spaces-home';

const FINGERPRINT_HOME =
  'set -o pipefail; cd "$CONFIG"/ && find . -path ./lost+found -prune -o -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | cut -d" " -f1';

const fingerprintHome = async (sandbox, signal) => {
  const output = await run(sandbox, FINGERPRINT_HOME, {
    sudo: true,
    env: { CONFIG: GUI_CONFIG_PATH },
    timeoutMs: MOVE_LIMIT_MS,
    signal,
  });
  return output.trim();
};

const savedCopyOf = async (oldSandbox, signal) => {
  const snapshotId =
    oldSandbox.status === 'stopped' ? oldSandbox.currentSnapshotId : (await oldSandbox.stop({ signal })).snapshot?.id;
  if (!snapshotId) throw new Error(`${oldSandbox.name} has no saved copy to move from`);
  return snapshotId;
};

/**
 * @param {any} oldSandbox
 * @param {{ name: string, region: string, boot: () => Promise<any>, signal?: AbortSignal }} options
 */
export const moveDesktopHome = async (oldSandbox, { name, region, boot, signal }) => {
  const env = { CONFIG: GUI_CONFIG_PATH };
  const timings = {};
  let last = Date.now();
  const lap = (step) => {
    const now = Date.now();
    timings[step] = now - last;
    last = now;
  };

  const [{ Sandbox }, { Drive }] = await Promise.all([sandboxSdk(), drivesSdk()]);
  const snapshotId = await savedCopyOf(oldSandbox, signal);
  const drive = await Drive.getOrCreate({
    ...credentials(),
    name,
    region,
    maxSize: DESKTOP_DRIVE_MAX_BYTES,
    signal,
  });
  const copier = await Sandbox.create({
    ...credentials(),
    name,
    source: { type: 'snapshot', snapshotId },
    region,
    failoverRegions: [],
    mounts: { [MOVE_TARGET]: /** @type {any} */ (drive) },
    timeout: 10 * MINUTE,
    resources: { vcpus: GUI_VCPUS },
    persistent: false,
    tags: { app: 'spaces' },
    signal,
  });
  lap('openMs');

  const sized = await run(copier, 'du -sb "$CONFIG" | cut -f1', { sudo: true, env, signal });
  const bytes = Number(sized.trim());
  if (!Number.isFinite(bytes) || bytes > MOVE_MAX_BYTES) {
    throw new Error(`The home folder is too big to move to a Drive (${bytes} bytes)`);
  }
  const fingerprint = await fingerprintHome(copier, signal);
  await run(copier, `cp -a "$CONFIG"/. ${MOVE_TARGET}/ && chown -R 1000:1000 ${MOVE_TARGET} && sync`, {
    sudo: true,
    env,
    timeoutMs: MOVE_LIMIT_MS,
    signal,
  });
  lap('copyMs');

  await copier.stop({ signal });
  await copier.delete({ signal });
  lap('saveMs');

  const sandbox = await boot();
  if ((await fingerprintHome(sandbox, signal)) !== fingerprint) {
    throw new Error('The moved home folder does not match the original');
  }
  lap('checkMs');
  return { sandbox, details: { bytes, ...timings } };
};

const IMAGE_DESKTOP_PORT = 3010;

const IMAGE_DESKTOP_ENV = {
  CUSTOM_PORT: String(IMAGE_DESKTOP_PORT),
  CUSTOM_HTTPS_PORT: String(IMAGE_DESKTOP_PORT + 1),
  START_DOCKER: 'false',
};

export const startImageDesktop = async (
  sandbox,
  { password, env: typeEnv = {}, resetFiles = [], unpackZips = false, alongside = null },
) => {
  await Promise.all([
    startSpaceLogin(sandbox, {
      port: GUI_PORT,
      targetPort: IMAGE_DESKTOP_PORT,
      secret: password,
      upstreamBasicAuth: true,
      unpackZips,
    }),
    alongside,
  ]);
  const env = { ...GUI_STREAM_ENV, ...typeEnv, ...IMAGE_DESKTOP_ENV };

  await run(
    sandbox,
    [
      'rmdir "$CONFIG"/lost+found 2>/dev/null || true',
      ...resetFiles.map(
        (file) =>
          `dir=$(realpath -m "$(dirname "$CONFIG"/${JSON.stringify(file)})"); case "$dir/" in "$(realpath -m "$CONFIG")"/*) rm -f "$dir"/${JSON.stringify(file.split('/').pop())} ;; esac`,
      ),
      `if ! pgrep -x s6-svscan >/dev/null; then env -u SPACE_PASSWORD -u SPACE_TICKET -u CONFIG HOME=${IMAGE_DESKTOP_CONFIG} PUID=1000 PGID=1000 PASSWORD="$SPACE_PASSWORD" SELKIES_FILE_TRANSFERS=upload,download SELKIES_UI_SIDEBAR_SHOW_FILES=True setsid -f unshare --pid --fork --mount-proc /init >/tmp/spaces-desktop.log 2>&1 </dev/null; fi`,
      `for i in $(seq 1 120); do code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:${IMAGE_DESKTOP_PORT}/); [ "$code" != 000 ] && break; sleep 0.5; done`,
      `[ "$code" = 401 ] || { echo "desktop answered $code without a password"; exit 2; }`,
      `[ "$(curl -s -o /dev/null -w '%{http_code}' -u "${GUI_USERNAME}:$SPACE_PASSWORD" http://127.0.0.1:${IMAGE_DESKTOP_PORT}/)" = 200 ] || { echo "desktop rejected the space password"; exit 3; }`,
      ...spaceLoginChecks(GUI_PORT),
    ].join('\n'),
    {
      step: 'wait for app',
      env: { ...env, SPACE_PASSWORD: password, SPACE_TICKET: createSpaceTicket(password), CONFIG: GUI_CONFIG_PATH },
      timeoutMs: 4 * MINUTE,
      login: false,
    },
  );

  return sandbox.domain(GUI_PORT);
};

export const startGuiApp = async (
  sandbox,
  { image, password, build, env: typeEnv = {}, resetFiles = [], unpackZips = false, alongside = null },
) => {
  const [picked] = await Promise.all([
    timeStep('pick desktop image', () => pickGuiImage(sandbox, { image, build })),
    startSpaceLogin(sandbox, {
      port: GUI_PORT,
      targetPort: DESKTOP_TARGET_PORT,
      secret: password,
      upstreamBasicAuth: true,
      unpackZips,
    }),
    alongside,
  ]);
  const env = { ...GUI_STREAM_ENV, ...typeEnv };
  const extraEnv = Object.keys(env)
    .map((name) => `-e ${name}="$${name}"`)
    .join(' ');

  try {
    await run(
      sandbox,
      [
        `docker rm -f ${GUI_CONTAINER} >/dev/null 2>&1 || true`,
        ...resetFiles.map(
          (file) =>
            `dir=$(realpath -m "$(dirname "$CONFIG"/${JSON.stringify(file)})"); case "$dir/" in "$(realpath -m "$CONFIG")"/*) rm -f "$dir"/${JSON.stringify(file.split('/').pop())} ;; esac`,
        ),
        `docker run -d --name ${GUI_CONTAINER} -p 127.0.0.1:${DESKTOP_TARGET_PORT}:3000 -e PUID=1000 -e PGID=1000 -e PASSWORD="$SPACE_PASSWORD" -e SELKIES_FILE_TRANSFERS=upload,download -e SELKIES_UI_SIDEBAR_SHOW_FILES=True --shm-size=1g ${extraEnv} -v "$CONFIG":/config "$IMAGE" >/dev/null || exit 1`,
        `for i in $(seq 1 120); do code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:${DESKTOP_TARGET_PORT}/); [ "$code" != 000 ] && break; sleep 0.5; done`,
        `[ "$code" = 401 ] || { echo "desktop answered $code without a password"; exit 2; }`,
        `[ "$(curl -s -o /dev/null -w '%{http_code}' -u "${GUI_USERNAME}:$SPACE_PASSWORD" http://127.0.0.1:${DESKTOP_TARGET_PORT}/)" = 200 ] || { echo "desktop rejected the space password"; exit 3; }`,
        ...spaceLoginChecks(GUI_PORT),
      ].join('; '),
      {
        step: 'wait for app',
        sudo: true,
        env: {
          ...env,
          SPACE_PASSWORD: password,
          SPACE_TICKET: createSpaceTicket(password),
          CONFIG: GUI_CONFIG_PATH,
          IMAGE: picked.runImage,
        },
        timeoutMs: 4 * MINUTE,
      },
    );
  } catch (err) {
    await run(sandbox, `docker rm -f ${GUI_CONTAINER} >/dev/null 2>&1 || true`, { sudo: true }).catch(() => {});
    throw err;
  }

  if (picked.state === 'outdated') await updateGuiImageLater(sandbox, { image, build });
  else await removeOldGuiImages(sandbox, { image, build });

  return sandbox.domain(GUI_PORT);
};
