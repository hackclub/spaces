import path from "path";
import { SANDBOX_ROOT } from "../../integrations/vercel-sandbox.js";
import { BadRequest } from "../../lib/errors.js";

export const DEFAULT_WORKSPACE_DIR = "/config/workspace";
export const PROJECTS_DIR = "/config/projects";

const sanitizeWorkspaceDir = (homeDir) => {
  if (!homeDir || typeof homeDir !== "string" || !homeDir.trim()) {
    return DEFAULT_WORKSPACE_DIR;
  }

  let dir = homeDir.trim().replace(/[^a-zA-Z0-9/_.\-]/g, "");
  if (!dir.startsWith("/")) {
    dir = `/config/${dir}`;
  }

  dir = path.posix.normalize(dir);

  if (dir !== "/config" && !dir.startsWith("/config/")) {
    return DEFAULT_WORKSPACE_DIR;
  }

  return dir;
};

export const sanitizeSpaceName = (name) => {
  const cleaned = (typeof name === "string" ? name : "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^a-zA-Z0-9_.-]/g, "")
    .replace(/^\.+/, "")
    .slice(0, 64);
  return cleaned;
};

const GITHUB_REPO_PATTERN = /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9_.-]{1,100}?)(?:\.git)?(?:\/(?:tree|blob|commits?)\/[^\s]*)?\/?(?:[?#][^\s]*)?$/;

export const parseGithubRepo = (value) => {
  if (typeof value !== "string" || !value.trim()) return null;
  const match = value.trim().length <= 300 ? value.trim().match(GITHUB_REPO_PATTERN) : null;
  if (!match || match[2].startsWith(".") || match[2].startsWith("-")) {
    throw new BadRequest("Use a GitHub repo link like https://github.com/you/project");
  }
  return { owner: match[1], name: match[2], url: `https://github.com/${match[1]}/${match[2]}.git` };
};

export const spaceNameFor = (workspaceDir) => path.posix.basename(sanitizeWorkspaceDir(workspaceDir));

export const toSandboxPath = (workspaceDir) => `${SANDBOX_ROOT}${sanitizeWorkspaceDir(workspaceDir).slice("/config".length)}`;
