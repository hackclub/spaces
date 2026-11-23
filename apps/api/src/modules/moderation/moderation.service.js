import path from 'path';
import { findSandbox, SANDBOX_ROOT } from '../../integrations/vercel-sandbox.js';
import { startSpaceApp, removeSpaceCredentials } from '../spaces/lifecycle.service.js';
import { newSpaceSecret, sealSpaceSecret, spaceEnterUrl } from '../../lib/space-tickets.js';
import { recordRunStop } from '../spaces/space-runs.repo.js';
import { BadRequest, Forbidden, NotFound, PayloadTooLarge, ServiceUnavailable } from '../../lib/errors.js';
import { updateSpace, clearSpaceLock } from './moderation.repo.js';

export const stopSandbox = async (space) => {
  const sandbox = await findSandbox(space.sandbox_name);
  if (sandbox && sandbox.status === 'running') {
    await sandbox.stop();
  }
};

export const lockSpace = async (space, actor, reason) => {
  await stopSandbox(space);

  await updateSpace(space.id, {
    running: false,
    access_url: null,
    run_secret: sealSpaceSecret(newSpaceSecret()),
    locked_at: new Date(),
    locked_reason: reason,
    locked_by: actor.id,
  });

  if (space.running) {
    await recordRunStop(space.id, 'locked');
  }
};

export const unlockSpace = (space) => clearSpaceLock(space.id);

export const MAX_PREVIEW_BYTES = 1024 * 1024;
export const MAX_DOWNLOAD_BYTES = 4 * 1024 * 1024;
export const DEFAULT_BROWSE_PATH = SANDBOX_ROOT;

export const cleanPath = (value) => {
  const raw = typeof value === 'string' && value.trim() ? value.trim() : DEFAULT_BROWSE_PATH;
  if (!raw.startsWith('/') || raw.includes('\0')) {
    throw new BadRequest(`Use a path inside ${SANDBOX_ROOT}`);
  }
  const clean = path.posix.normalize(raw);
  if (clean !== SANDBOX_ROOT && !clean.startsWith(`${SANDBOX_ROOT}/`)) {
    throw new Forbidden(`Only the space's own files, inside ${SANDBOX_ROOT}, can be browsed here`);
  }
  return clean;
};

export const parentPath = (dir) => (dir === SANDBOX_ROOT ? null : path.posix.dirname(dir));

const PROTECTED = '*/.wakatime.cfg|*/.config/gh|*/.config/gh/*|*/.ssh|*/.ssh/*|*/.git-credentials';

const RESOLVE = [
  'real=$(realpath -e -- "$TARGET" 2>/dev/null) || exit 3',
  'case "$real" in "$ROOT"|"$ROOT"/*) ;; *) exit 5 ;; esac',
  `case "$real" in ${PROTECTED}) exit 6 ;; esac`,
].join('; ');

const pathErrors = (exitCode) => {
  if (exitCode === 5) throw new Forbidden(`That leads outside ${SANDBOX_ROOT}, so it can't be opened here`);
  if (exitCode === 6) throw new Forbidden("That's a login or key file, so it can't be opened here");
};

const sandboxFor = async (space) => {
  const sandbox = await findSandbox(space.sandbox_name);
  if (!sandbox) {
    throw new NotFound("This space's machine could not be found");
  }
  return sandbox;
};

const runAsRoot = async (sandbox, script, env) => {
  const result = await sandbox.runCommand({ cmd: 'bash', args: ['-c', script], env, sudo: true });
  return { exitCode: result.exitCode, stdout: await result.stdout() };
};

export const listDirectory = async (space, dir) => {
  const sandbox = await sandboxFor(space);
  const { exitCode, stdout } = await runAsRoot(
    sandbox,
    `${RESOLVE}; test -d "$real" || exit 3; find "$real" -mindepth 1 -maxdepth 1 -printf "%y\\t%s\\t%T@\\t%f\\n" 2>/dev/null | head -n 2000`,
    { TARGET: dir, ROOT: SANDBOX_ROOT },
  );
  pathErrors(exitCode);
  if (exitCode === 3) {
    throw new NotFound('That folder does not exist');
  }

  const kinds = { d: 'folder', f: 'file', l: 'link' };
  return stdout
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [kind, size, modified, ...name] = line.split('\t');
      return {
        name: name.join('\t'),
        type: kinds[kind] ?? 'other',
        size: Number(size),
        modified: new Date(Number(modified) * 1000).toISOString(),
      };
    })
    .sort((x, y) =>
      (x.type === 'folder') === (y.type === 'folder') ? x.name.localeCompare(y.name) : x.type === 'folder' ? -1 : 1,
    );
};

export const readSpaceFile = async (space, file, { maxBytes }) => {
  const sandbox = await sandboxFor(space);
  const { exitCode, stdout } = await runAsRoot(
    sandbox,
    `${RESOLVE}; test -f "$real" || exit 3; size=$(stat -c %s "$real"); [ "$size" -le "$MAX" ] || { echo "$size"; exit 4; }; head -c "$((MAX + 1))" "$real" | base64 -w0`,
    { TARGET: file, ROOT: SANDBOX_ROOT, MAX: String(maxBytes) },
  );
  pathErrors(exitCode);
  const tooBig = (size) =>
    new PayloadTooLarge(
      `That file is ${size ? `${Math.ceil(size / 1024 / 1024)} MB, ` : ''}over the ${Math.round(maxBytes / 1024 / 1024)} MB limit here. Use full access to get it.`,
    );
  if (exitCode === 3) {
    throw new NotFound('That file does not exist');
  }
  if (exitCode === 4) {
    throw tooBig(Number(stdout.trim()));
  }
  if (exitCode !== 0) {
    throw new Error(`Reading ${file} failed with exit code ${exitCode}`);
  }
  const content = Buffer.from(stdout.trim(), 'base64');
  if (content.length > maxBytes) {
    throw tooBig(null);
  }
  return content;
};

export const looksLikeText = (buffer) => !buffer.subarray(0, 8000).includes(0);

const removeOwnerCredentials = async (sandbox, space) => {
  if (!(await removeSpaceCredentials(sandbox, space))) {
    throw new ServiceUnavailable(
      "Couldn't sign this space out of the owner's GitHub and Hackatime, so full access wasn't opened. Try again.",
    );
  }
};

export const openForModeration = async (space) => {
  const sandbox = await sandboxFor(space);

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
