import path from 'path';
import {
  desktopDriveFiles,
  findSandbox,
  GUI_CONFIG_PATH,
  IMAGE_DESKTOP_CONFIG,
  runBounded,
  SANDBOX_ROOT,
  stopAndMeasure,
} from '../../integrations/vercel-sandbox.js';
import { bootImageDesktop, startSpaceApp, removeSpaceCredentials } from '../spaces/lifecycle.service.js';
import { newSpaceSecret, sealSpaceSecret, spaceEnterUrl } from '../../lib/space-tickets.js';
import { recordRunStop, recordRunUsage } from '../spaces/space-runs.repo.js';
import { BadRequest, Forbidden, NotFound, PayloadTooLarge, ServiceUnavailable } from '../../lib/errors.js';
import { updateSpace, clearSpaceLock } from './moderation.repo.js';
import { logger } from '../../lib/logger.js';

export const stopSandbox = async (space) => {
  const sandbox = await findSandbox(space.sandbox_name);
  if (sandbox?.status !== 'running') return false;
  const { bytes, usage } = await stopAndMeasure(sandbox, space);
  if (bytes !== null) await updateSpace(space.id, { stored_bytes: bytes });
  if (space.running) await recordRunUsage(space.id, usage);
  return true;
};

export const lockSpace = async (space, actor, reason) => {
  await updateSpace(space.id, {
    running: false,
    access_url: null,
    run_secret: sealSpaceSecret(newSpaceSecret()),
    locked_at: new Date(),
    locked_reason: reason,
    locked_by: actor.id,
  });

  await recordRunStop(space.id, 'locked');

  try {
    await stopSandbox(space);
    return { machineOff: true };
  } catch (err) {
    logger.error(`Failed to switch off the machine of locked space ${space.id}`, { err });
    return { machineOff: false };
  }
};

export const unlockSpace = (space) => clearSpaceLock(space.id);

export const MAX_PREVIEW_BYTES = 1024 * 1024;
export const MAX_DOWNLOAD_BYTES = 4 * 1024 * 1024;

const browseRoot = (space) => (space.drive_name ? GUI_CONFIG_PATH : SANDBOX_ROOT);

export const cleanPath = (space, value) => {
  const root = browseRoot(space);
  const raw = typeof value === 'string' && value.trim() ? value.trim() : root;
  if (!raw.startsWith('/') || raw.includes('\0')) {
    throw new BadRequest(`Use a path inside ${root}`);
  }
  const clean = path.posix.normalize(raw);
  if (clean === SANDBOX_ROOT) {
    return root;
  }
  if (clean !== root && !clean.startsWith(`${root}/`)) {
    throw new Forbidden(`Only the space's own files, inside ${root}, can be browsed here`);
  }
  return clean;
};

export const parentPath = (space, dir) => (dir === browseRoot(space) ? null : path.posix.dirname(dir));

const PROTECTED =
  '*/.wakatime.cfg|*/.config/gh|*/.config/gh/*|*/.ssh|*/.ssh/*|*/.git-credentials|*/.config/chromium|*/.config/chromium/*|*/.cache/chromium|*/.cache/chromium/*';
const PROTECTED_PATH =
  /\/\.wakatime\.cfg$|\/\.config\/gh(\/|$)|\/\.ssh(\/|$)|\/\.git-credentials$|\/\.(config|cache)\/chromium(\/|$)/;

const RESOLVE = [
  'real=$(realpath -e -- "$TARGET" 2>/dev/null) || exit 3',
  'case "$real" in "$ROOT"|"$ROOT"/*) ;; *) exit 5 ;; esac',
  `case "$real" in ${PROTECTED}) exit 6 ;; esac`,
].join('; ');

const outsideError = (root) => new Forbidden(`That leads outside ${root}, so it can't be opened here`);
const protectedError = () => new Forbidden("That's a login or key file, so it can't be opened here");

const pathErrors = (exitCode, root) => {
  if (exitCode === 5) throw outsideError(root);
  if (exitCode === 6) throw protectedError();
};

const sandboxFor = async (space) => {
  const sandbox = await findSandbox(space.sandbox_name);
  if (!sandbox) {
    throw new NotFound("This space's machine could not be found");
  }
  return sandbox;
};

const READ_TIMEOUT_MS = 2 * 60 * 1000;

const runAsRoot = async (sandbox, script, env) => {
  const { exitCode, stdout, stopped } = await runBounded(
    sandbox,
    { cmd: 'bash', args: ['-c', script], env, sudo: true },
    { timeoutMs: READ_TIMEOUT_MS },
  );
  if (stopped) throw new Error(`Couldn't look inside ${sandbox.name}. ${stopped}`);
  return { exitCode, stdout };
};

const machineView = (space, target) =>
  space.drive_name
    ? { target: IMAGE_DESKTOP_CONFIG + target.slice(GUI_CONFIG_PATH.length), root: IMAGE_DESKTOP_CONFIG }
    : { target, root: SANDBOX_ROOT };

const runningImageMachine = async (space) => {
  const sandbox = await findSandbox(space.sandbox_name);
  return sandbox?.status === 'running' ? sandbox : null;
};

const drivePath = (target) => target.slice(GUI_CONFIG_PATH.length) || '/';

const driveFailure = (err, missing) => {
  if (['ENOENT', 'ENOTDIR', 'EISDIR', 'not_found'].includes(err?.code)) throw new NotFound(missing);
  if (err?.code === 'EACCES') throw outsideError(GUI_CONFIG_PATH);
  throw err;
};

const statOnDrive = async (files, target, missing) => {
  if (PROTECTED_PATH.test(target)) throw protectedError();
  const inside = drivePath(target);
  const parts = inside.split('/').filter(Boolean);
  const prefixes = parts.map((_, index) => `/${parts.slice(0, index + 1).join('/')}`);
  const results = await Promise.allSettled(prefixes.map((prefix) => files.stat(prefix)));
  if (results.some((result) => result.status === 'fulfilled' && result.value.type === 'symlink')) {
    throw new Forbidden("That's a link, so it can't be opened here. Open the file it points to instead.");
  }
  const failed = results.find((result) => result.status === 'rejected');
  if (failed) driveFailure(failed.reason, missing);
  const last = results.at(-1);
  return { inside, stat: last?.status === 'fulfilled' ? last.value : { type: 'dir' } };
};

const KINDS = { d: 'folder', f: 'file', l: 'link' };
const DRIVE_KINDS = { dir: 'folder', file: 'file', symlink: 'link' };
const MAX_ENTRIES = 2000;

const byFolderThenName = (x, y) =>
  (x.type === 'folder') === (y.type === 'folder') ? x.name.localeCompare(y.name) : x.type === 'folder' ? -1 : 1;

const listDriveDirectory = async (space, dir) => {
  const missing = 'That folder does not exist';
  const files = await desktopDriveFiles(space.drive_name);
  const { inside, stat } = await statOnDrive(files, dir, missing);
  if (stat.type !== 'dir') throw new NotFound(missing);

  const entries = [];
  try {
    for await (const entry of await files.readdir(inside)) {
      entries.push({
        name: path.posix.basename(entry.path),
        type: DRIVE_KINDS[entry.type] ?? 'other',
        size: entry.size,
        modified: new Date(entry.mtime).toISOString(),
      });
      if (entries.length >= MAX_ENTRIES) break;
    }
  } catch (err) {
    driveFailure(err, missing);
  }
  return entries.sort(byFolderThenName);
};

export const listDirectory = async (space, dir) => {
  const sandbox = space.drive_name ? await runningImageMachine(space) : await sandboxFor(space);
  if (!sandbox) {
    return listDriveDirectory(space, dir);
  }

  const { target, root } = machineView(space, dir);
  const { exitCode, stdout } = await runAsRoot(
    sandbox,
    `${RESOLVE}; test -d "$real" || exit 3; find "$real" -mindepth 1 -maxdepth 1 -printf "%y\\t%s\\t%T@\\t%f\\n" 2>/dev/null | head -n ${MAX_ENTRIES}`,
    { TARGET: target, ROOT: root },
  );
  pathErrors(exitCode, root);
  if (exitCode === 3) {
    throw new NotFound('That folder does not exist');
  }

  return stdout
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [kind, size, modified, ...name] = line.split('\t');
      return {
        name: name.join('\t'),
        type: KINDS[kind] ?? 'other',
        size: Number(size),
        modified: new Date(Number(modified) * 1000).toISOString(),
      };
    })
    .sort(byFolderThenName);
};

const tooBig = (size, maxBytes) =>
  new PayloadTooLarge(
    `That file is ${size ? `${Math.ceil(size / 1024 / 1024)} MB, ` : ''}over the ${Math.round(maxBytes / 1024 / 1024)} MB limit here. Use full access to get it.`,
  );

const readDriveFile = async (space, file, maxBytes) => {
  const missing = 'That file does not exist';
  const files = await desktopDriveFiles(space.drive_name);
  const { inside, stat } = await statOnDrive(files, file, missing);
  if (stat.type !== 'file') throw new NotFound(missing);
  if (stat.size > maxBytes) throw tooBig(stat.size, maxBytes);

  const content = Buffer.from(await files.readFile(inside).catch((err) => driveFailure(err, missing)));
  if (content.length > maxBytes) throw tooBig(null, maxBytes);
  return content;
};

export const readSpaceFile = async (space, file, { maxBytes }) => {
  const sandbox = space.drive_name ? await runningImageMachine(space) : await sandboxFor(space);
  if (!sandbox) {
    return readDriveFile(space, file, maxBytes);
  }

  const { target, root } = machineView(space, file);
  const { exitCode, stdout } = await runAsRoot(
    sandbox,
    `${RESOLVE}; test -f "$real" || exit 3; size=$(stat -c %s "$real"); [ "$size" -le "$MAX" ] || { echo "$size"; exit 4; }; head -c "$((MAX + 1))" "$real" | base64 -w0`,
    { TARGET: target, ROOT: root, MAX: String(maxBytes) },
  );
  pathErrors(exitCode, root);
  if (exitCode === 3) {
    throw new NotFound('That file does not exist');
  }
  if (exitCode === 4) {
    throw tooBig(Number(stdout.trim()), maxBytes);
  }
  if (exitCode !== 0) {
    throw new Error(`Reading ${file} failed with exit code ${exitCode}`);
  }
  const content = Buffer.from(stdout.trim(), 'base64');
  if (content.length > maxBytes) {
    throw tooBig(null, maxBytes);
  }
  return content;
};

const MACHINE_FIELDS = ['status', 'region', 'vcpus', 'memory', 'image', 'persistent', 'createdAt', 'statusUpdatedAt'];

const describeMachine = async (space) => {
  try {
    const sandbox = await findSandbox(space.sandbox_name);
    if (!sandbox) return null;
    return Object.fromEntries(MACHINE_FIELDS.map((field) => [field, sandbox[field] ?? null]));
  } catch (err) {
    return { error: err?.message ?? 'Could not read the machine' };
  }
};

export const describeSpace = async (space, owner) => ({
  id: space.id,
  name: space.name,
  type: space.type,
  region: space.region,
  engine: space.drive_name ? 'image' : 'classic',
  running: space.running,
  creating: space.creating,
  transition: space.transition ?? null,
  update_ready: space.update_ready ?? false,
  locked_at: space.locked_at,
  locked_reason: space.locked_reason,
  hackatime_excluded: space.hackatime_excluded,
  created_at: space.created_at,
  started_at: space.started_at,
  last_opened_at: space.last_opened_at,
  last_active_at: space.last_active_at ?? null,
  sandbox_name: space.sandbox_name,
  drive_name: space.drive_name ?? null,
  owner: owner ? { id: owner.id, username: owner.username ?? null } : null,
  machine: await describeMachine(space),
});

export const looksLikeText = (buffer) => !buffer.subarray(0, 8000).includes(0);

const removeOwnerCredentials = async (sandbox, space) => {
  if (!(await removeSpaceCredentials(sandbox, space))) {
    throw new ServiceUnavailable(
      "Couldn't sign this space out of the owner's accounts, so full access wasn't opened. Try again.",
    );
  }
};

export const openForModeration = async (space) => {
  const sandbox = space.drive_name && !space.running ? await bootImageDesktop(space) : await sandboxFor(space);

  if (space.running && space.access_url && space.run_secret && space.ticket_login) {
    await removeOwnerCredentials(sandbox, space);
    return {
      type: space.type,
      open_url: spaceEnterUrl(space.access_url, space.run_secret),
      started: false,
      credentials_removed: true,
    };
  }

  const secret = newSpaceSecret();
  const accessUrl = await startSpaceApp(sandbox, space, secret);
  await removeOwnerCredentials(sandbox, space);

  await updateSpace(space.id, {
    access_url: space.locked_at ? null : accessUrl,
    run_secret: sealSpaceSecret(secret),
    ticket_login: true,
  });

  return { type: space.type, open_url: spaceEnterUrl(accessUrl, secret), started: true, credentials_removed: true };
};
