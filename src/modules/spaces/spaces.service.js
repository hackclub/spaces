import { findSandbox } from "../../integrations/vercel-sandbox.js";
import { spaceEnterUrl } from "../../lib/space-tickets.js";
import { BadRequest, Conflict, Forbidden, NotFound } from "../../lib/errors.js";
import { spaceNameFor } from "./workspace.js";
import { findOwnedSpace as findOwnedSpaceRow, findOpenableSpace, touchLastOpened, listUserSpaceRows, listSpacesByUserId } from "./spaces.repo.js";

export const lockedError = (space, action = "used") => new Forbidden(
  `This space was paused by Hack Club moderators and can't be ${action}${space.locked_reason ? `. Reason: ${space.locked_reason}` : "."}`,
  { code: "space_locked" }
);

export const requireSpaceId = (spaceId) => {
  if (!spaceId) {
    throw new BadRequest("Space ID is required");
  }
};

export const findOwnedSpace = (actor, spaceId) => findOwnedSpaceRow(actor.id, spaceId);

const withoutLogin = (url) => {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    parsed.username = '';
    parsed.password = '';
    return parsed.toString();
  } catch {
    return null;
  }
};

export const spaceOpenLink = async (spaceId, user) => {
  const space = await findOpenableSpace(user.id, spaceId);
  if (!space) {
    throw new NotFound("Space not found");
  }
  if (space.locked_at) {
    throw lockedError(space, "opened");
  }
  if (!space.running || !space.access_url) {
    throw new Conflict("Start this space first.");
  }

  await touchLastOpened(space.id);

  if (!space.ticket_login || !space.password) {
    return { needsRestart: true };
  }
  return { url: spaceEnterUrl(space.access_url, space.password) };
};

export const getContainerStatus = async (actor, spaceId) => {
  requireSpaceId(spaceId);

  try {
    const space = await findOwnedSpace(actor, spaceId);

    if (!space) {
      throw new NotFound("Space not found or not owned by user");
    }

    const sandbox = await findSandbox(space.container_id);
    if (!sandbox) {
      throw new NotFound("This space's machine could not be found");
    }

    return {
      spaceId: space.id,
      containerId: space.container_id,
      type: space.type,
      description: space.description,
      accessUrl: space.access_url,
      status: sandbox.status,
      running: sandbox.status === "running",
      startedAt: space.started_at,
      finishedAt: null,
    };
  } catch (err) {
    console.error("Sandbox error:", err);

    if (err instanceof NotFound) {
      throw err;
    }

    throw new Error("Failed to get space status", { cause: err });
  }
};

export const getUserSpaces = async (actor) => {
  try {
    const spaces = await listUserSpaceRows(actor.id);

    return spaces.map(({ workspace_dir, locked_at, locked_reason, ticket_login, ...space }) => {
      if (locked_at) {
        return {
          ...space,
          access_url: null,
          running: false,
          folder: space.type === "code-server" ? spaceNameFor(workspace_dir) : null,
          needs_restart: false,
          locked: true,
          locked_reason,
          status: 'locked'
        };
      }
      return {
        ...space,
        access_url: withoutLogin(space.access_url),
        folder: space.type === "code-server" ? spaceNameFor(workspace_dir) : null,
        needs_restart: Boolean(space.running && !ticket_login),
        status: space.running ? 'running' : 'stopped'
      };
    });
  } catch (err) {
    console.error("Database error:", err);
    throw new Error("Failed to get user spaces", { cause: err });
  }
};

export const getSpacesByUserId = async (userId) => {
  if (!userId) {
    throw new BadRequest("User ID is required");
  }

  try {
    return await listSpacesByUserId(userId);
  } catch (err) {
    console.error("Database error:", err);
    throw new Error("Failed to get spaces for user", { cause: err });
  }
};
