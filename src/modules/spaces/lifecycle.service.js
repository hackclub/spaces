import pg from "../../lib/db.js";
import { ensureHackclubVerified } from "../users/users.service.js";
import { getUserPrimaryMembership } from "../clubs/clubs.service.js";
import { recordRunStart, recordRunStop } from "./space-runs.repo.js";
import { findTemplate } from "./templates.service.js";
import { hasPermission } from "../roles/permissions.service.js";
import { currentHackatimeKey } from "../oauth/hackatime.service.js";
import { currentGithubLogin } from "../oauth/github.service.js";
import { newSpaceSecret } from "../../lib/space-tickets.js";
import { HttpError, BadRequest, Forbidden, NotFound, Conflict, ServiceUnavailable } from "../../lib/errors.js";
import crypto from "crypto";
import { config as appConfig } from "../../lib/config.js";
import {
  CODE_SERVER_PORT,
  GUI_PORT,
  GUI_VCPUS,
  SANDBOX_IMAGE,
  sandboxNameFor,
  createSandbox,
  findSandbox,
  setupCodeServer,
  startCodeServer,
  installUserExtensions,
  setupGuiApp,
  startGuiApp,
  startLoveApp,
  ensureHackatime,
  writeHackatimeConfig,
  hackatimeMachineFor,
  signInGithub,
  signOutGithub,
  clearHackatimeKey
} from "../../integrations/vercel-sandbox.js";
import { spaceConfigs, configFor, hasBetaAccess, availableSpaceTypes, WAKATIME_CLI_VERSION } from "./catalog.js";
import { DEFAULT_WORKSPACE_DIR, PROJECTS_DIR, sanitizeSpaceName, parseGithubRepo, toSandboxPath } from "./workspace.js";
import { lockedError, requireSpaceId, findOwnedSpace } from "./spaces.service.js";
import { findSpaceById } from "./spaces.repo.js";

export const startSpaceApp = (sandbox, space, password) => {
  const config = configFor(space.type);
  if (config?.kind === "gui") {
    return startGuiApp(sandbox, { image: config.image, password, build: config.build, env: config.env, resetFiles: config.resetFiles });
  }
  if (config?.kind === "web") {
    return startLoveApp(sandbox, { password, dataPath: toSandboxPath(space.workspace_dir), firstProjectName: space.name, wakatimeVersion: WAKATIME_CLI_VERSION });
  }
  return startCodeServer(sandbox, { password, workspacePath: toSandboxPath(space.workspace_dir) });
};

const githubTarget = (config) => {
  if (config?.kind === "editor") return { desktop: false };
  if (config?.kind === "gui" && config.github) return { desktop: true };
  return null;
};

const syncSpaceGithub = async (sandbox, user, config) => {
  const target = githubTarget(config);
  if (!target) return;
  const github = await currentGithubLogin(user);
  if (github) {
    await signInGithub(sandbox, github, target);
  } else {
    await signOutGithub(sandbox, target);
  }
};

export const removeSpaceCredentials = async (sandbox, space) => {
  const config = configFor(space.type);
  const target = githubTarget(config);
  const [signedOut, keyCleared] = await Promise.all([
    target ? signOutGithub(sandbox, target) : true,
    clearHackatimeKey(sandbox, { desktop: config?.kind === "gui" })
  ]);
  return signedOut && keyCleared;
};

const writeSpaceHackatime = (sandbox, config, apiKey, spaceId) =>
  writeHackatimeConfig(sandbox, apiKey, hackatimeMachineFor(spaceId), { inHome: config.kind !== "gui" });

const createGuiSandbox = async (sandboxName, type, config) => {
  const options = { port: GUI_PORT, vcpus: config.vcpus ?? GUI_VCPUS };
  const template = await findTemplate(type, config).catch((err) => {
    console.error(`Failed to look up the ${type} template:`, err.message);
    return null;
  });

  if (template) {
    try {
      return await createSandbox(sandboxName, { ...options, snapshotId: template.snapshot_id });
    } catch (err) {
      console.error(`Failed to create ${sandboxName} from the ${type} template, falling back:`, err.message);
      const leftover = await findSandbox(sandboxName).catch(() => null);
      await leftover?.delete().catch(() => {});
    }
  }

  return createSandbox(sandboxName, options);
};

const SPACE_LIMIT_LOCK = 7301;

const RESERVATION_MS = 15 * 60 * 1000;

const runningLimitError = (maxRunning) => new BadRequest(maxRunning === 1
  ? "You can only have one space running at a time. Please stop your other space first."
  : maxRunning === 0
    ? "You can't start spaces right now."
    : `You can only have ${maxRunning} spaces running at a time. Please stop one first.`,
  maxRunning > 0 ? { code: "running_limit", data: { reason: "running_limit" } } : undefined);

const removeStalePlaceholders = async (user) => {
  const stale = await pg('spaces')
    .where({ user_id: user.id, creating: true })
    .where((query) => query.whereNull('reserved_at').orWhere('reserved_at', '<', new Date(Date.now() - RESERVATION_MS)))
    .del()
    .returning(['container_id']);

  for (const { container_id: name } of stale) {
    if (!name) continue;
    const leftover = await findSandbox(name).catch(() => null);
    await leftover?.delete().catch((err) => {
      console.error(`Failed to clean up stale sandbox ${name}:`, err.message);
    });
  }
};

const reserveSpaceSlot = (user, { spaceId = null, placeholder = null }) => pg.transaction(async (trx) => {
  await trx.raw('select pg_advisory_xact_lock(?, ?)', [SPACE_LIMIT_LOCK, user.id]);

  const freshSince = new Date(Date.now() - RESERVATION_MS);
  const spaces = await trx('spaces').where('user_id', user.id).select('id', 'running', 'reserved_at');
  const active = spaces.filter((space) => space.id !== spaceId
    && (space.running || (space.reserved_at && new Date(space.reserved_at) > freshSince)));

  if (placeholder) {
    const maxSpaces = user.max_spaces ?? 3;
    if (spaces.length >= maxSpaces) {
      throw new Forbidden(`Maximum space limit reached (${maxSpaces} spaces)`, { code: "space_limit" });
    }
  }

  const maxRunning = user.max_running ?? 1;
  if (active.length >= maxRunning) {
    throw runningLimitError(maxRunning);
  }

  let reservedId = spaceId;
  if (placeholder) {
    const [row] = await trx('spaces')
      .insert({ ...placeholder, user_id: user.id, running: false, creating: true, reserved_at: new Date() })
      .returning(['id']);
    reservedId = row.id;
  } else {
    const current = spaces.find((space) => space.id === spaceId);
    if (current?.reserved_at && new Date(current.reserved_at) > freshSince) {
      throw new Conflict("This space is already starting. Give it a moment.");
    }
    await trx('spaces').where('id', spaceId).update({ reserved_at: new Date() });
  }

  return reservedId;
});

const lifecycleStep = async (failure, task) => {
  try {
    return await task();
  } catch (err) {
    console.error("Sandbox error:", err);

    if (err instanceof HttpError) {
      throw err;
    }

    throw new Error(failure, { cause: err });
  }
};

export const createContainer = async (actor, type, name, repo = null) => {
  if (appConfig.spacesCreationPaused) {
    throw new ServiceUnavailable("Space creation is temporarily paused for maintenance. Your existing spaces are unaffected.");
  }

  if (!type) {
    throw new BadRequest("Missing space type");
  }

  const user = { ...actor };

  if (!(await hasPermission(user, 'spaces.skip_verification'))) {
    const membership = await getUserPrimaryMembership(user.id);
    if (!membership) {
      const verificationStatus = await ensureHackclubVerified(user);
      if (!['verified', 'verified_eligible', 'verified_but_over_18'].includes(verificationStatus)) {
        throw new Forbidden("You must be a verified Hack Club member or a club member to create a space. Please link your Hack Club account and complete verification, or link to a club.", { code: "verification_required" });
      }
    }
  }

  const typeLower = type.toLowerCase();

  const config = spaceConfigs[typeLower];
  if (!config || (config.beta && !hasBetaAccess(user))) {
    throw new BadRequest("Invalid space type", {
      data: { validTypes: availableSpaceTypes(user).map((spaceType) => spaceType.value) }
    });
  }

  const isGui = config.kind === "gui";
  const isEditor = config.kind === "editor";
  const secret = newSpaceSecret();
  const githubRepo = isEditor ? parseGithubRepo(repo) : null;
  const spaceName = isGui ? null : sanitizeSpaceName(name) || sanitizeSpaceName(githubRepo?.name);
  if (!isGui && !spaceName) {
    throw new BadRequest("Give your space a name, using letters, numbers, dashes, underscores or dots.");
  }
  const workspaceDir = isEditor ? `/config/${spaceName}` : isGui ? DEFAULT_WORKSPACE_DIR : PROJECTS_DIR;
  const sandboxName = sandboxNameFor(crypto.randomUUID());

  await removeStalePlaceholders(user);
  const reservedId = await reserveSpaceSlot(user, {
    placeholder: {
      container_id: sandboxName,
      type: typeLower,
      name: spaceName ?? config.label,
      description: config.description,
      image: isGui ? config.image : SANDBOX_IMAGE,
      port: isGui ? GUI_PORT : CODE_SERVER_PORT,
      workspace_dir: workspaceDir,
      password: secret,
      ticket_login: true
    }
  });

  let sandbox = null;

  try {
    sandbox = isGui
      ? await createGuiSandbox(sandboxName, typeLower, config)
      : await createSandbox(sandboxName);

    if (isGui) {
      await setupGuiApp(sandbox, { image: config.image, build: config.build });
    }
    user.hackatime_api_key = await currentHackatimeKey(user);
    if (config.hackatime) {
      await writeSpaceHackatime(sandbox, config, user.hackatime_api_key, reservedId);
    }
    if (isEditor) {
      await setupCodeServer(sandbox, {
        workspacePath: toSandboxPath(workspaceDir),
        hackatimeApiKey: user.hackatime_api_key,
        hackatimeMachine: hackatimeMachineFor(reservedId),
        repoUrl: githubRepo?.url,
        github: await currentGithubLogin(user)
      });
    }

    const access_url = await startSpaceApp(sandbox, { type: typeLower, workspace_dir: workspaceDir, name: spaceName }, secret);
    if (isEditor) {
      await installUserExtensions(sandbox, user.vscode_extensions);
    }
    if (isGui && config.github) {
      await syncSpaceGithub(sandbox, user, config);
    }

    const [newSpace] = await pg('spaces')
      .where('id', reservedId)
      .update({
        access_url,
        running: true,
        creating: false,
        reserved_at: null,
        created_at: new Date(),
        started_at: new Date(),
        last_opened_at: new Date()
      })
      .returning(['id', 'container_id', 'type', 'description', 'image', 'port', 'access_url', 'running']);

    await recordRunStart({ id: newSpace.id, user_id: user.id, type: newSpace.type });

    return {
      message: "Space created successfully",
      spaceId: newSpace.id,
      containerId: newSpace.container_id,
      type: newSpace.type,
      description: newSpace.description,
      image: newSpace.image,
      port: newSpace.port,
      accessUrl: newSpace.access_url
    };
  } catch (err) {
    console.error("Sandbox error:", err);

    if (sandbox) {
      await sandbox.delete().catch((deleteErr) => {
        console.error(`Failed to clean up sandbox ${sandboxName}:`, deleteErr.message);
      });
    }

    await pg('spaces').where({ id: reservedId, creating: true }).del().catch((deleteErr) => {
      console.error(`Failed to remove the placeholder for ${sandboxName}:`, deleteErr.message);
    });

    if (err instanceof HttpError) {
      throw err;
    }

    throw new Error("Failed to create space", { cause: err });
  }
};

export const startContainer = async (actor, spaceId) => {
  requireSpaceId(spaceId);

  const user = { ...actor };
  let reserved = false;

  try {
    const space = await findOwnedSpace(user, spaceId);

    if (!space) {
      throw new NotFound("Space not found or not owned by user");
    }

    if (space.locked_at) {
      throw lockedError(space, "started");
    }

    if (space.creating) {
      throw new Conflict("This space is still being created.");
    }

    await reserveSpaceSlot(user, { spaceId: space.id });
    reserved = true;

    const sandbox = await findSandbox(space.container_id);
    if (!sandbox) {
      throw new NotFound("This space's machine could not be found");
    }

    const secret = newSpaceSecret();

    const config = configFor(space.type);
    user.hackatime_api_key = await currentHackatimeKey(user);
    if (config?.hackatime) {
      await writeSpaceHackatime(sandbox, config, user.hackatime_api_key, space.id);
    }

    const access_url = await startSpaceApp(sandbox, space, secret);

    if (config?.kind === "editor" && user.hackatime_api_key) {
      await ensureHackatime(sandbox, user.hackatime_api_key, hackatimeMachineFor(space.id));
    }
    await syncSpaceGithub(sandbox, user, config);
    if (config?.kind === "editor") {
      await installUserExtensions(sandbox, user.vscode_extensions);
    }

    await pg('spaces')
      .where('id', space.id)
      .update({
        running: true,
        reserved_at: null,
        started_at: new Date(),
        last_opened_at: new Date(),
        access_url,
        password: secret,
        ticket_login: true
      });
    reserved = false;

    await recordRunStart(space);

    return {
      message: "Space started successfully",
      spaceId: space.id,
      containerId: space.container_id,
    };
  } catch (err) {
    console.error("Sandbox error:", err);

    if (reserved) {
      await pg('spaces').where('id', spaceId).update({ reserved_at: null }).catch(() => {});
    }

    if (err instanceof HttpError) {
      throw err;
    }

    throw new Error("Failed to start space", { cause: err });
  }
};

const stopSpace = (findSpace, reason) => lifecycleStep("Failed to stop space", async () => {
  const space = await findSpace();

  if (!space) {
    throw new NotFound("Space not found or not owned by user");
  }

  const sandbox = await findSandbox(space.container_id);
  if (sandbox) {
    await sandbox.stop();
  }

  await pg('spaces')
    .where('id', space.id)
    .update({
      running: false
    });

  await recordRunStop(space.id, reason);

  return {
    message: "Space stopped successfully",
    spaceId: space.id,
    containerId: space.container_id,
  };
});

export const stopContainer = async (actor, spaceId) => {
  requireSpaceId(spaceId);
  return stopSpace(() => findOwnedSpace(actor, spaceId), 'user');
};

export const adminStopSpace = async (spaceId, { reason = 'admin' } = {}) => {
  requireSpaceId(spaceId);
  return stopSpace(() => findSpaceById(spaceId), reason);
};

const removeSpace = async (space) => {
  const sandbox = await findSandbox(space.container_id);
  if (sandbox) {
    await sandbox.delete();
  }

  await recordRunStop(space.id, 'deleted');

  await pg('spaces')
    .where('id', space.id)
    .delete();

  return {
    message: "Space deleted successfully",
    spaceId: space.id,
  };
};

export const deleteSpace = async (actor, spaceId) => {
  requireSpaceId(spaceId);

  return lifecycleStep("Failed to delete space", async () => {
    const space = await findOwnedSpace(actor, spaceId);

    if (!space) {
      throw new NotFound("Space not found or not owned by user");
    }

    if (space.locked_at) {
      throw lockedError(space, "deleted");
    }

    return removeSpace(space);
  });
};

export const adminDeleteSpace = async (spaceId) => {
  requireSpaceId(spaceId);

  return lifecycleStep("Failed to delete space", async () => {
    const space = await findSpaceById(spaceId);

    if (!space) {
      throw new NotFound("Space not found");
    }

    return removeSpace(space);
  });
};
