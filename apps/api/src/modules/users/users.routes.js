import express from 'express';
import { validate } from '../../lib/http/validate.js';
import { z, hackatimeKey, extensionList } from '../../lib/schemas.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { resolveAccess, isStaffPermissionList, grantableRoles } from '../roles/permissions.service.js';
import { githubOAuthConfigured } from '../../integrations/github.js';
import { githubStatus } from '../oauth/github.service.js';
import {
  hackatimeOAuthConfigured,
  revokeHackatimeToken,
  decryptToken,
  readHackatimeKey,
  sealHackatimeKey,
} from '../../integrations/hackatime.js';
import { countUserSpaces, markHackatimePromptAnswered, updateUser, findUserById } from './users.repo.js';
import { THEME_KEYS } from './editor-themes.js';
import { chooseUsername, usernameState } from './username.service.js';
import { spaceAccess } from '../spaces/access.service.js';
import { applyThemeToRunningSpaces } from '../spaces/editor-theme.service.js';
import { getUserPrimaryMembership } from '../clubs/clubs.service.js';

const router = express.Router();

router.get('/me', requireAuth, async (req, res) => {
  const { user } = req;
  const access = await resolveAccess(user, req);
  const permissions = [...access.permissions];
  const hackatimeAvailable = hackatimeOAuthConfigured();
  const hackatimeLinked = Boolean(user.hackatime_linked_at);
  const github = githubStatus(user);
  const [membership, spaceAccessState] = await Promise.all([getUserPrimaryMembership(user.id), spaceAccess(user)]);

  return res.status(200).json({
    success: true,
    data: {
      username: user.username,
      username_state: usernameState(user),
      email: user.email,
      access: spaceAccessState,
      slack_display_name: user.slack_display_name || null,
      slack_avatar_url: user.slack_avatar_url || null,
      is_admin: isStaffPermissionList(permissions) || access.grants.length > 0 || Boolean(access.viewingAs),
      is_superadmin: Boolean(access.user.is_superadmin),
      permissions,
      grantable_roles: await grantableRoles(access.grants),
      viewing_as: access.viewingAs,
      has_hackatime_key: Boolean(user.hackatime_api_key),
      hackatime_available: hackatimeAvailable,
      hackatime_linked: hackatimeLinked,
      hackatime_prompt:
        hackatimeAvailable && !hackatimeLinked && !user.hackatime_api_key && !user.hackatime_prompt_answered_at,
      hackatime_needs_switch: hackatimeAvailable && !hackatimeLinked && Boolean(user.hackatime_api_key),
      hackclub_id: user.hackclub_id,
      hackclub_verification_status: user.hackclub_verification_status,
      vscode_extensions: user.vscode_extensions,
      theme: user.theme ?? null,
      club: membership
        ? {
            name: membership.club_name,
            display_name: membership.display_name || membership.club_name,
            role: membership.role === 'leader' && !user.hackclub_id ? 'member' : membership.role,
          }
        : null,
      github_username: user.github_linked_at ? user.github_username : null,
      github_available: githubOAuthConfigured(),
      github_linked: github === 'connected',
      github_reconnect: github === 'reconnect',
    },
  });
});

router.get('/limits', requireAuth, async (req, res) => {
  const { user } = req;

  const counts = await countUserSpaces(user.id);

  res.json({
    success: true,
    data: {
      spaces: counts.spaces,
      max_spaces: user.max_spaces,
      running: counts.running,
      max_running: user.max_running,
      storage_bytes: counts.storage_bytes,
      max_storage_gb: user.max_storage_gb,
    },
  });
});

router.post('/hackatime-prompt', requireAuth, async (req, res) => {
  await markHackatimePromptAnswered(req.user.id);
  res.json({ success: true });
});

const profileUpdate = z.object({
  username: z.string().optional(),
  hackatime_api_key: hackatimeKey.nullable().optional(),
  vscode_extensions: extensionList.optional(),
  theme: z.enum(THEME_KEYS).optional(),
});

const updateProfile = async (req, res) => {
  const { user } = req;
  const { username, hackatime_api_key, vscode_extensions, theme } = req.body;

  const updates = {};

  if (username !== undefined) {
    await chooseUsername(user, username);
  }

  let replacedHackatimeToken = null;
  if (hackatime_api_key !== undefined && hackatime_api_key !== readHackatimeKey(user.hackatime_api_key)) {
    replacedHackatimeToken = decryptToken(user.hackatime_token);
    updates.hackatime_api_key = sealHackatimeKey(hackatime_api_key);
    updates.hackatime_user_id = null;
    updates.hackatime_linked_at = null;
    updates.hackatime_token = null;
    if (!hackatime_api_key) updates.hackatime_unlinked_at = new Date();
  }

  if (vscode_extensions !== undefined) {
    updates.vscode_extensions = vscode_extensions;
  }

  const themeChanged = theme !== undefined && theme !== user.theme;
  if (themeChanged) {
    updates.theme = theme;
  }

  if (Object.keys(updates).length > 0) {
    await updateUser(user.id, updates);
  }

  await revokeHackatimeToken(replacedHackatimeToken);
  if (themeChanged) {
    await applyThemeToRunningSpaces(user.id, theme);
  }

  const updatedUser = await findUserById(user.id);

  res.status(200).json({
    success: true,
    message: 'Profile updated successfully',
    data: {
      username: updatedUser.username,
      username_state: usernameState(updatedUser),
      email: updatedUser.email,
      has_hackatime_key: Boolean(updatedUser.hackatime_api_key),
      vscode_extensions: updatedUser.vscode_extensions,
      theme: updatedUser.theme ?? null,
    },
  });
};

router.patch('/me', requireAuth, validate({ body: profileUpdate }), updateProfile);
router.put('/update', requireAuth, validate({ body: profileUpdate }), updateProfile);

export default router;
