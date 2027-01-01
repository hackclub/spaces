import pg from '../../lib/db.js';
import { recordRunStart, recordRunStop, recordRunUsage } from './space-runs.repo.js';
import { recordMeasurement } from './measurements.repo.js';
import { findTemplate } from './templates.service.js';
import { currentHackatimeKey } from '../oauth/hackatime.service.js';
import { newSpaceSecret, sealSpaceSecret } from '../../lib/space-tickets.js';
import { HttpError, BadRequest, Forbidden, NotFound, Conflict, ServiceUnavailable } from '../../lib/errors.js';
import crypto from 'crypto';
import { config as appConfig } from '../../lib/config.js';
import { BOOT_LIMIT_MS, CLEAN_UP_LIMIT_MS, MOVE_LIMIT_MS } from '../../lib/run-limits.js';
import { gotNoAnswer, runOrCancel, runWithin, withinLimit } from '../../lib/deadline.js';
import { watchSteps } from '../../lib/slow-steps.js';
import { stepsInMs, timeStep } from '../../lib/step-times.js';
import {
  GUI_PORT,
  GUI_VCPUS,
  matchVcpus,
  matchSessionTimeout,
  sandboxNameFor,
  createSandbox,
  findSandbox,
  wakeSandbox,
  deleteSandbox,
  removeSandbox,
  setupCodeServer,
  startCodeServer,
  runStartupScript,
  startGuiApp,
  startImageDesktop,
  createImageDesktop,
  moveDesktopHome,
  deleteDesktopDrive,
  stopAndMeasure,
  usageBeforeRemoval,
  usageOf,
  startLoveApp,
  STOP_LIMIT_MS,
  cloneGodotProject,
  ensureHackatime,
  hackatimeMachineFor,
  signOutBrowser,
} from '../../integrations/vercel-sandbox.js';
import { removeSpaceHackatimeKey, setUpSpaceHackatime } from './space-hackatime.service.js';
import { configFor, hasBetaAccess, availableSpaceTypes, isBeta } from './catalog.js';
import { betaOverrides, usesPrebuiltImage, desktopImagesForEveryone } from './type-settings.repo.js';
import { requireSpaceAccess } from './access.service.js';
import { requireStorageRoom, storedBytesUpdate } from './storage.service.js';
import { syncSpaceGithub, signSpaceOut } from './space-github.service.js';
import { currentGithubLogin } from '../oauth/github.service.js';
import {
  GUI_HOME_DIR,
  PROJECTS_DIR,
  editorWorkspaceDir,
  sanitizeSpaceName,
  parseGithubRepo,
  toSandboxPath,
} from './workspace.js';
import { lockedError, requireSpaceId, findOwnedSpace } from './spaces.service.js';
import { deleteSpaceRow, findSpaceById } from './spaces.repo.js';
import { removeMachineAndDrive, removeUnfinishedSpace } from './unfinished-spaces.service.js';
import { requireRunningRoom } from './running-limit.js';
import { lockUserSpaces, isBusy, busyError, claimSpace, releaseSpace } from './transitions.js';
import { logger } from '../../lib/logger.js';
import { editorThemeFor } from '../users/editor-themes.js';
import { DEFAULT_REGION, REGIONS, OFFERED_REGION_IDS, isOfferedRegion } from './regions.js';

/**
 * @param {any} sandbox
 * @param {any} space
 * @param {string} password
 * @param {{ alongside?: Promise<any> | null, editorSetUp?: { extensions?: string, theme?: any, addWakatime?: boolean } | null }} [options]
 */
export const startSpaceApp = async (sandbox, space, password, { alongside = null, editorSetUp = null } = {}) => {
  const config = configFor(space.type);
  if (config?.kind === 'gui' && space.drive_name) {
    return startImageDesktop(sandbox, {
      password,
      env: config.env,
      resetFiles: config.resetFiles,
      unpackZips: config.unpackZips,
      alongside,
    });
  }
  if (config?.kind === 'gui') {
    return startGuiApp(sandbox, {
      image: config.image,
      password,
      build: config.build,
      env: config.env,
      resetFiles: config.resetFiles,
      unpackZips: config.unpackZips,
      alongside,
    });
  }
  if (config?.kind === 'web') {
    return startLoveApp(sandbox, {
      password,
      dataPath: toSandboxPath(space.workspace_dir),
      firstProjectName: space.name,
      alongside,
    });
  }
  const [url] = await Promise.all([
    startCodeServer(sandbox, {
      password,
      workspacePath: toSandboxPath(space.workspace_dir),
      setUp: editorSetUp,
    }),
    alongside,
  ]);
  return url;
};

export const removeSpaceCredentials = async (sandbox, space) => {
  const removed = await Promise.all([
    signSpaceOut(sandbox, space),
    removeSpaceHackatimeKey(sandbox, space),
    configFor(space.type)?.browserLogin ? signOutBrowser(sandbox) : true,
  ]);
  return removed.every(Boolean);
};

const placement = (region) => ({ region, failoverRegions: REGIONS[region].failoverRegions });

const createGuiSandbox = async (sandboxName, type, config, region) => {
  const options = { port: GUI_PORT, vcpus: config.vcpus ?? GUI_VCPUS, ...placement(region) };
  const template = await findTemplate(type, config, region).catch((err) => {
    logger.error(`Failed to look up the ${type} template in ${region}`, { err });
    return null;
  });

  if (template) {
    try {
      return await createSandbox(sandboxName, { ...options, snapshotId: template.snapshot_id });
    } catch (err) {
      if (gotNoAnswer(err)) throw err;
      logger.error(`Failed to create ${sandboxName} from the ${type} template, falling back`, { err });
      await removeSandbox(sandboxName);
    }
  }

  return createSandbox(sandboxName, options);
};

/**
 * @param {any} space
 * @param {any} config
 * @param {{ signal?: AbortSignal }} [options]
 */
const imageDesktopFor = (space, config, { signal } = {}) =>
  createImageDesktop(space.sandbox_name, {
    image: config.prebuiltImage,
    driveName: space.drive_name,
    region: space.region,
    vcpus: config.vcpus ?? GUI_VCPUS,
    signal,
  });

const replaceImageDesktop = async (space, config) => {
  const old = await findSandbox(space.sandbox_name);
  if (old && space.running) await recordRunUsage(space.id, await usageBeforeRemoval(old));
  if (old) {
    await deleteSandbox(old).catch((err) => {
      logger.error(`Failed to remove the old machine of ${space.sandbox_name}`, { err });
    });
  }
  return imageDesktopFor(space, config);
};

export const bootImageDesktop = (space) => replaceImageDesktop(space, configFor(space.type));

const getsDesktopImage = async (user, type, config) =>
  config?.kind === 'gui' &&
  Boolean(config.prebuiltImage) &&
  (config.imageOnly ||
    ((await usesPrebuiltImage(type).catch(() => false)) &&
      (hasBetaAccess(user) || (await desktopImagesForEveryone().catch(() => false)))));

const removeFailedMove = async (name) => {
  await removeSandbox(name).catch((err) => {
    logger.error(`Failed to clean up machine ${name}`, { err });
  });
  await deleteDesktopDrive(name).catch((err) => {
    logger.error(`Failed to clean up drive ${name}`, { err });
  });
};

const moveToDesktopImage = async (space, config, limitMs) => {
  const old = await findSandbox(space.sandbox_name);
  if (!old) return null;

  const name = sandboxNameFor(crypto.randomUUID());
  const moved = { ...space, sandbox_name: name, drive_name: name };
  const signal = AbortSignal.timeout(limitMs);

  let sandbox;
  try {
    const { sandbox: machine, details } = await withinLimit(
      moveDesktopHome(old, {
        name,
        region: space.region,
        boot: () => imageDesktopFor(moved, config, { signal }),
        signal,
      }),
      signal,
    );
    await pg('spaces')
      .where('id', space.id)
      .update({ sandbox_name: name, drive_name: name, stored_bytes: details.bytes });
    sandbox = machine;
    logger.info(`Moved space ${space.id} from ${space.sandbox_name} to the ${space.type} image`, {
      ...details,
      region: space.region,
    });
  } catch (err) {
    logger.error(`Failed to move space ${space.id} to the ${space.type} image, starting it the old way`, { err });
    await removeFailedMove(name);
    return null;
  }

  await deleteSandbox(old, { deleteOrphanSnapshots: true }).catch((err) => {
    logger.error(`Failed to remove the old machine ${space.sandbox_name} of space ${space.id}`, { err });
  });
  return { sandbox, space: moved };
};

export const createEditorSandbox = async (sandboxName, type, config, region, { throwaway = false } = {}) => {
  const options = { ...placement(region), throwaway };
  const image =
    config.prebuiltImage && (await usesPrebuiltImage(type).catch(() => false)) ? config.prebuiltImage : null;
  if (image) {
    try {
      return await createSandbox(sandboxName, { ...options, image });
    } catch (err) {
      if (gotNoAnswer(err)) throw err;
      logger.error(`Failed to create ${sandboxName} from the ${type} image, falling back`, { err });
      await removeSandbox(sandboxName);
    }
  }
  return createSandbox(sandboxName, options);
};

const spaceLimitError = (maxSpaces) =>
  new Forbidden(
    maxSpaces === 0
      ? "You can't create spaces right now."
      : `You already have ${maxSpaces} ${maxSpaces === 1 ? 'space' : 'spaces'}, the most you can have. Delete one to make a new one.`,
    { code: 'space_limit' },
  );

const reserveSpaceSlot = (user, { spaceId = null, type = null, placeholder = null }) =>
  pg.transaction(async (trx) => {
    await lockUserSpaces(trx, user.id);

    const spaces = await trx('spaces')
      .where('user_id', user.id)
      .select('id', 'type', 'running', 'reserved_at', 'creating', 'transition');
    const active = spaces.filter((space) => space.id !== spaceId && (space.running || isBusy(space)));

    if (placeholder) {
      const kept = spaces.filter((space) => !space.creating || isBusy(space));
      if (kept.length >= user.max_spaces) {
        throw spaceLimitError(user.max_spaces);
      }
      await requireStorageRoom(trx, user);
    }

    requireRunningRoom({ active, starting: placeholder ?? { type }, maxRunning: user.max_running });

    let reservedId = spaceId;
    if (placeholder) {
      const [row] = await trx('spaces')
        .insert({
          ...placeholder,
          user_id: user.id,
          running: false,
          creating: true,
          reserved_at: new Date(),
          transition: 'creating',
        })
        .returning(['id']);
      reservedId = row.id;
    } else {
      const current = spaces.find((space) => space.id === spaceId);
      if (current && isBusy(current)) {
        throw busyError(current);
      }
      await trx('spaces').where('id', spaceId).update({ reserved_at: new Date(), transition: 'starting' });
    }

    return reservedId;
  });

const requireUnlocked = async (updated, spaceId) => {
  if (updated) return;
  const space = await findSpaceById(spaceId);
  throw space ? lockedError(space, 'started') : new NotFound('Space not found');
};

const tookTooLong = (doing, cause) =>
  new ServiceUnavailable(`${doing} your space took too long, so it was stopped. Try again in a minute.`, { cause });

const SLOW_BOOT_STEP_MS = 30 * 1000;

const editorPreferences = (user) => ({
  extensions: user.vscode_extensions,
  theme: editorThemeFor(user.theme),
});

const watchBoot = (action, spaceId) => {
  const steps = watchSteps(logger.child({ action }), { spaceId });
  return {
    run: (step, task) => steps.run(step, task, { slowMs: SLOW_BOOT_STEP_MS }),
    failedStep: () => steps.failed,
    times: () => stepsInMs(steps.times),
  };
};

const measureBoot = async ({ kind, space, country, startedAt, ok, steps }) => {
  const totalMs = Date.now() - startedAt;
  const { id: spaceId, type, region } = space;
  logger.info('Space timing', { action: kind, spaceId, type, region, ok, totalMs, steps });
  await recordMeasurement({ kind, type, region, country, valueMs: totalMs, ok, steps });
};

const lifecycleStep = async ({ failure, tookTooLong: message }, task) => {
  try {
    return await task();
  } catch (err) {
    logger.error('Sandbox error', { err });

    if (err instanceof HttpError) {
      throw err;
    }
    if (gotNoAnswer(err)) {
      throw new ServiceUnavailable(message, { cause: err });
    }

    throw new Error(failure, { cause: err });
  }
};

/**
 * @param {any} actor
 * @param {string} type
 * @param {string} name
 * @param {string | null} [repo]
 * @param {string} [region]
 * @param {{ country?: string | null }} [options]
 */
export const createSpace = async (actor, type, name, repo = null, region = DEFAULT_REGION, { country = null } = {}) => {
  if (appConfig.spacesCreationPaused) {
    throw new ServiceUnavailable(
      'Space creation is temporarily paused for maintenance. Your existing spaces are unaffected.',
    );
  }

  if (!type) {
    throw new BadRequest('Missing space type');
  }

  if (!isOfferedRegion(region)) {
    throw new BadRequest('Unknown server location', { data: { regions: OFFERED_REGION_IDS } });
  }

  const user = { ...actor };

  await requireSpaceAccess(user);

  const typeLower = type.toLowerCase();

  const config = configFor(typeLower);
  const betas = await betaOverrides();
  if (!config || (isBeta(typeLower, betas) && !hasBetaAccess(user))) {
    throw new BadRequest('Invalid space type', {
      data: { validTypes: availableSpaceTypes(user, { betas }).map((spaceType) => spaceType.value) },
    });
  }

  const isGui = config.kind === 'gui';
  const isEditor = config.kind === 'editor';
  const secret = newSpaceSecret();
  const githubRepo = isEditor || config.repo ? parseGithubRepo(repo) : null;
  const spaceName = isGui ? null : sanitizeSpaceName(name) || sanitizeSpaceName(githubRepo?.name);
  const displayName = isGui && typeof name === 'string' ? name.trim().replace(/\s+/g, ' ').slice(0, 64) : '';
  if (!isGui && !spaceName) {
    throw new BadRequest('Give your space a name, using letters, numbers, dashes, underscores or dots.');
  }
  const workspaceDir = isEditor ? editorWorkspaceDir(spaceName) : isGui ? GUI_HOME_DIR : PROJECTS_DIR;
  const sandboxName = sandboxNameFor(crypto.randomUUID());
  const driveName = (await getsDesktopImage(user, typeLower, config)) ? sandboxName : null;

  const reservedId = await reserveSpaceSlot(user, {
    placeholder: {
      sandbox_name: sandboxName,
      region,
      type: typeLower,
      name: spaceName ?? (displayName || config.label),
      description: config.description,
      workspace_dir: workspaceDir,
      run_secret: sealSpaceSecret(secret),
      ticket_login: true,
      drive_name: driveName,
    },
  });

  const createStartedAt = Date.now();
  const steps = watchBoot('create', reservedId);
  const measure = (ok) =>
    measureBoot({
      kind: 'create',
      space: { id: reservedId, type: typeLower, region },
      country,
      startedAt: createStartedAt,
      ok,
      steps: steps.times(),
    });
  const hackatimeKey = currentHackatimeKey(user);
  const cloneLogin = githubRepo ? currentGithubLogin(user) : Promise.resolve(null);
  hackatimeKey.catch(() => {});
  cloneLogin.catch(() => {});

  try {
    const access_url = await runOrCancel(BOOT_LIMIT_MS, async () => {
      const sandbox = await steps.run('create machine', () =>
        driveName
          ? imageDesktopFor({ sandbox_name: sandboxName, drive_name: driveName, region }, config)
          : isGui
            ? createGuiSandbox(sandboxName, typeLower, config, region)
            : createEditorSandbox(sandboxName, typeLower, config, region),
      );

      user.hackatime_api_key = await hackatimeKey;
      const signIn = () =>
        timeStep('sign in to GitHub', () => syncSpaceGithub(sandbox, { id: reservedId, type: typeLower }, user));
      const setUpFiles = async () => {
        const login = await cloneLogin;
        await steps.run('set up editor', () =>
          setupCodeServer(sandbox, {
            workspacePath: workspaceDir,
            hackatimeApiKey: user.hackatime_api_key,
            hackatimeMachine: hackatimeMachineFor(reservedId),
            repoUrl: githubRepo?.url,
            cloneToken: login?.token ?? null,
          }),
        );
      };

      const url = await steps.run('start app', () =>
        startSpaceApp(
          sandbox,
          { type: typeLower, workspace_dir: workspaceDir, name: spaceName, drive_name: driveName },
          secret,
          {
            editorSetUp: isEditor ? { ...editorPreferences(user), addWakatime: Boolean(user.hackatime_api_key) } : null,
            alongside: Promise.all([
              isEditor && setUpFiles(),
              isEditor && signIn(),
              timeStep('set up Hackatime', () =>
                setUpSpaceHackatime(sandbox, user, { id: reservedId, type: typeLower }),
              ),
              isGui && githubRepo
                ? cloneLogin.then((login) =>
                    cloneGodotProject(sandbox, {
                      repoUrl: githubRepo.url,
                      folder: githubRepo.name,
                      token: login?.token,
                    }),
                  )
                : null,
            ]),
          },
        ),
      );
      if (!isEditor) await steps.run('sign in', signIn);
      return url;
    });

    await requireSpaceAccess(user, { confirmClub: false });

    const [newSpace] = await pg('spaces')
      .where('id', reservedId)
      .whereNull('locked_at')
      .update({
        access_url,
        running: true,
        creating: false,
        reserved_at: null,
        transition: null,
        created_at: new Date(),
        started_at: new Date(),
        last_opened_at: new Date(),
      })
      .returning(['id', 'sandbox_name', 'type', 'description', 'access_url']);
    await requireUnlocked(newSpace, reservedId);

    await recordRunStart({ ...newSpace, user_id: user.id }, { country, accessUrl: access_url });
    await measure(true);

    return {
      message: 'Space created successfully',
      spaceId: newSpace.id,
      sandboxName: newSpace.sandbox_name,
      type: newSpace.type,
      description: newSpace.description,
      accessUrl: newSpace.access_url,
    };
  } catch (err) {
    logger.error('Sandbox error', { action: 'create', spaceId: reservedId, step: steps.failedStep(), err });

    try {
      await removeMachineAndDrive({ sandbox_name: sandboxName, drive_name: driveName });
      if (gotNoAnswer(err)) await releaseSpace(reservedId);
      else await removeUnfinishedSpace(reservedId);
    } catch (cleanUpErr) {
      logger.error(`Failed to clean up ${sandboxName}, leaving it for the next check`, {
        spaceId: reservedId,
        err: cleanUpErr,
      });
      await releaseSpace(reservedId).catch(() => {});
    }

    if (err instanceof HttpError) {
      throw err;
    }

    await measure(false);
    if (gotNoAnswer(err)) throw tookTooLong('Creating', err);
    throw new Error('Failed to create space', { cause: err });
  }
};

const switchOffFailedStart = async (spaceId) => {
  let measured = null;
  try {
    measured = await runWithin(CLEAN_UP_LIMIT_MS, async () => {
      const space = await findSpaceById(spaceId);
      const sandbox = await findSandbox(space?.sandbox_name);
      const isOn = sandbox?.status === 'running' || sandbox?.status === 'pending';
      return isOn ? stopAndMeasure(sandbox, space, { limitMs: CLEAN_UP_LIMIT_MS }) : null;
    });
  } catch (err) {
    logger.error(`Failed to switch off the machine of space ${spaceId} after a failed start`, { err });
  }
  try {
    await pg('spaces')
      .where('id', spaceId)
      .update({ running: false, ...storedBytesUpdate(measured?.bytes ?? null) });
    await recordRunStop(spaceId, 'start-failed', { usage: measured?.usage ?? null });
  } catch (err) {
    logger.error(`Failed to mark space ${spaceId} stopped after a failed start`, { err });
  }
};

/**
 * @param {any} actor
 * @param {number} spaceId
 * @param {{ country?: string | null, moveLimitMs?: number }} [options]
 */
export const startSpace = async (actor, spaceId, { country = null, moveLimitMs = MOVE_LIMIT_MS } = {}) => {
  requireSpaceId(spaceId);

  const user = { ...actor };
  let reserved = false;
  let measure = null;
  let steps = null;

  try {
    let space = await findOwnedSpace(user, spaceId);

    if (!space) {
      throw new NotFound('Space not found or not owned by user');
    }

    if (space.locked_at) {
      throw lockedError(space, 'started');
    }

    if (space.creating) {
      throw new Conflict('This space is still being created.');
    }

    await requireSpaceAccess(user);

    await reserveSpaceSlot(user, { spaceId: space.id, type: space.type });
    reserved = true;
    const startStartedAt = Date.now();
    const boot = watchBoot('start', space.id);
    steps = boot;
    measure = (ok) =>
      measureBoot({ kind: 'start', space, country, startedAt: startStartedAt, ok, steps: boot.times() });

    const hackatimeKey = currentHackatimeKey(user);
    hackatimeKey.catch(() => {});
    const config = configFor(space.type);
    const secret = newSpaceSecret();
    const isEditor = config?.kind === 'editor';

    const { sandbox, access_url } = await runOrCancel(BOOT_LIMIT_MS, async () => {
      const moved =
        !space.drive_name && (await getsDesktopImage(user, space.type, config))
          ? await steps.run('move to image', () => moveToDesktopImage(space, config, moveLimitMs))
          : null;
      if (moved) space = moved.space;
      let machine =
        moved?.sandbox ??
        (await steps.run('find machine', () =>
          space.drive_name ? replaceImageDesktop(space, config) : findSandbox(space.sandbox_name),
        ));
      if (!machine) {
        throw new NotFound("This space's machine could not be found");
      }

      if (!space.drive_name) {
        if (space.running && machine.status !== 'running') await recordRunUsage(space.id, usageOf(machine));
        await matchSessionTimeout(machine);
        if (config?.kind === 'gui') await matchVcpus(machine, config.vcpus ?? GUI_VCPUS);
        if (machine.status !== 'running') {
          machine = (await steps.run('wake machine', () => wakeSandbox(space.sandbox_name))) ?? machine;
        }
      }
      user.hackatime_api_key = await hackatimeKey;

      const signIn = () => timeStep('sign in to GitHub', () => syncSpaceGithub(machine, space, user));
      const url = await steps.run('start app', () =>
        startSpaceApp(machine, space, secret, {
          editorSetUp: isEditor ? editorPreferences(user) : null,
          alongside: Promise.all([
            timeStep('set up Hackatime', () => setUpSpaceHackatime(machine, user, space)),
            isEditor && ensureHackatime(machine, user.hackatime_api_key, hackatimeMachineFor(space.id)),
            isEditor && signIn(),
          ]),
        }),
      );
      if (!isEditor) await steps.run('sign in', signIn);
      return { sandbox: machine, access_url: url };
    });

    await requireSpaceAccess(user, { confirmClub: false });

    const [started] = await pg('spaces')
      .where('id', space.id)
      .whereNull('locked_at')
      .update({
        running: true,
        reserved_at: null,
        transition: null,
        started_at: new Date(),
        last_opened_at: new Date(),
        last_active_at: null,
        update_ready_at: null,
        access_url,
        run_secret: sealSpaceSecret(secret),
        ticket_login: true,
      })
      .returning(['id']);
    await requireUnlocked(started, space.id);
    reserved = false;

    await recordRunStart(space, { country, accessUrl: access_url });
    await measure(true);

    if (isEditor || config?.kind === 'gui') {
      await runStartupScript(sandbox, { desktop: config?.kind === 'gui' });
    }

    return {
      message: 'Space started successfully',
      spaceId: space.id,
      sandboxName: space.sandbox_name,
    };
  } catch (err) {
    logger.error('Sandbox error', { action: 'start', spaceId, step: steps?.failedStep(), err });

    if (reserved) {
      await switchOffFailedStart(spaceId);
      await releaseSpace(spaceId).catch(() => {});
    }

    if (err instanceof HttpError) {
      throw err;
    }

    await measure?.(false);
    if (reserved && gotNoAnswer(err)) throw tookTooLong('Starting', err);
    throw new Error('Failed to start space', { cause: err });
  }
};

const STOPPING = {
  failure: 'Failed to stop space',
  tookTooLong: 'This space is taking too long to stop. It may still be stopping, so try again in a minute.',
};

const DELETING = {
  failure: 'Failed to delete space',
  tookTooLong: "This space is taking too long to delete, so it's still here. Try again in a minute.",
};

const switchOffMachine = async (space) => {
  const sandbox = await findSandbox(space.sandbox_name);
  if (!sandbox) return null;
  if (sandbox.status === 'stopped') return { bytes: null, usage: usageOf(sandbox) };
  return stopAndMeasure(sandbox, space, { limitMs: STOP_LIMIT_MS });
};

const shutDownSpace = (findSpace, reason) =>
  lifecycleStep(STOPPING, async () => {
    const found = await findSpace();

    if (!found) {
      throw new NotFound('Space not found or not owned by user');
    }

    const space = await claimSpace(found, 'stopping');
    let usage;

    try {
      const measured = await switchOffMachine(space);
      usage = measured?.usage;

      await pg('spaces')
        .where('id', space.id)
        .update({
          running: false,
          reserved_at: null,
          transition: null,
          ...storedBytesUpdate(measured?.bytes ?? null),
        });
    } catch (err) {
      await releaseSpace(space.id).catch(() => {});
      throw err;
    }

    await recordRunStop(space.id, reason, { usage });

    return {
      message: 'Space stopped successfully',
      spaceId: space.id,
      sandboxName: space.sandbox_name,
    };
  });

export const stopSpace = async (actor, spaceId) => {
  requireSpaceId(spaceId);
  return shutDownSpace(() => findOwnedSpace(actor, spaceId), 'user');
};

export const adminStopSpace = async (spaceId, { reason = 'admin' } = {}) => {
  requireSpaceId(spaceId);
  return shutDownSpace(() => findSpaceById(spaceId), reason);
};

const removeSpace = async (found) => {
  const space = await claimSpace(found, 'deleting');

  try {
    const sandbox = await findSandbox(space.sandbox_name);
    const usage = sandbox && space.running ? await usageBeforeRemoval(sandbox) : null;
    if (sandbox) {
      await deleteSandbox(sandbox, { deleteOrphanSnapshots: true });
    }
    await deleteDesktopDrive(space.drive_name);

    await recordRunStop(space.id, 'deleted', { usage });

    await deleteSpaceRow(space);
  } catch (err) {
    await releaseSpace(space.id).catch(() => {});
    throw err;
  }

  return {
    message: 'Space deleted successfully',
    spaceId: space.id,
  };
};

export const deleteSpace = async (actor, spaceId) => {
  requireSpaceId(spaceId);

  return lifecycleStep(DELETING, async () => {
    const space = await findOwnedSpace(actor, spaceId);

    if (!space) {
      throw new NotFound('Space not found or not owned by user');
    }

    if (space.locked_at) {
      throw lockedError(space, 'deleted');
    }

    return removeSpace(space);
  });
};

export const adminDeleteSpace = async (spaceId) => {
  requireSpaceId(spaceId);

  return lifecycleStep(DELETING, async () => {
    const space = await findSpaceById(spaceId);

    if (!space) {
      throw new NotFound('Space not found');
    }

    return removeSpace(space);
  });
};
