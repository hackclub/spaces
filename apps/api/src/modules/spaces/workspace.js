import path from 'path';
import { SANDBOX_ROOT } from '../../integrations/vercel-sandbox.js';
import { BadRequest } from '../../lib/errors.js';

const LEGACY_ROOT = '/config';
const DEFAULT_WORKSPACE_PATH = `${SANDBOX_ROOT}/workspace`;

export const GUI_HOME_DIR = `${SANDBOX_ROOT}/config`;
export const PROJECTS_DIR = `${SANDBOX_ROOT}/projects`;

export const editorWorkspaceDir = (spaceName) => `${SANDBOX_ROOT}/${spaceName}`;

export const sanitizeSpaceName = (name) => {
  const cleaned = (typeof name === 'string' ? name : '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9_.-]/g, '')
    .replace(/^\.+/, '')
    .slice(0, 64);
  return cleaned;
};

const GITHUB_REPO_PATTERN =
  /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9_.-]{1,100}?)(?:\.git)?(?:\/(?:tree|blob|commits?)\/[^\s]*)?\/?(?:[?#][^\s]*)?$/;

export const parseGithubRepo = (value) => {
  if (typeof value !== 'string' || !value.trim()) return null;
  const match = value.trim().length <= 300 ? value.trim().match(GITHUB_REPO_PATTERN) : null;
  if (!match || match[2].startsWith('.') || match[2].startsWith('-')) {
    throw new BadRequest('Use a GitHub repo link like https://github.com/you/project');
  }
  return { owner: match[1], name: match[2], url: `https://github.com/${match[1]}/${match[2]}.git` };
};

export const toSandboxPath = (workspaceDir) => {
  if (typeof workspaceDir !== 'string' || !workspaceDir.trim()) {
    return DEFAULT_WORKSPACE_PATH;
  }

  let dir = workspaceDir.trim().replace(/[^a-zA-Z0-9/_.\-]/g, '');
  if (!dir.startsWith('/')) {
    dir = `${LEGACY_ROOT}/${dir}`;
  }

  dir = path.posix.normalize(dir);

  if (dir === LEGACY_ROOT || dir.startsWith(`${LEGACY_ROOT}/`)) {
    dir = `${SANDBOX_ROOT}${dir.slice(LEGACY_ROOT.length)}`;
  }

  if (dir !== SANDBOX_ROOT && !dir.startsWith(`${SANDBOX_ROOT}/`)) {
    return DEFAULT_WORKSPACE_PATH;
  }

  return dir;
};

export const spaceNameFor = (workspaceDir) => path.posix.basename(toSandboxPath(workspaceDir));
