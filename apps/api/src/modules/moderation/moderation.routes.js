import express from 'express';
import { requirePermission, requireSuperadmin } from '../admin/admin.middleware.js';
import { adminStopSpace } from '../spaces/lifecycle.service.js';
import { logAdminAction } from '../admin/admin-log.repo.js';
import { canManageUser, STAFF_ONLY_MESSAGE } from '../roles/permissions.service.js';
import path from 'path';
import {
  lockSpace,
  unlockSpace,
  stopSandbox,
  cleanPath,
  parentPath,
  listDirectory,
  readSpaceFile,
  looksLikeText,
  openForModeration,
  describeSpace,
  MAX_PREVIEW_BYTES,
  MAX_DOWNLOAD_BYTES,
} from './moderation.service.js';
import { BadRequest, Forbidden, NotFound } from '../../lib/errors.js';
import { validate, idParam } from '../../lib/http/validate.js';
import { z, reason as reasonField } from '../../lib/schemas.js';
import { findSpaceById } from '../spaces/spaces.repo.js';
import { findUserById } from '../users/users.repo.js';
import { setHackatimeExcluded } from './moderation.repo.js';

const router = express.Router();

router.param('spaceId', idParam('Invalid space ID'));

const findSpace = async (req) => {
  const space = await findSpaceById(req.params.spaceId);
  if (!space) {
    throw new NotFound('Space not found');
  }
  const owner = await findUserById(space.user_id);
  if (!(await canManageUser(req.user, owner))) {
    throw new Forbidden(STAFF_ONLY_MESSAGE);
  }
  return { space, owner };
};

const withReason = validate({ body: z.object({ reason: reasonField.min(1, 'Give a reason') }) });
const withOptionalReason = validate({
  body: z.object({
    reason: reasonField
      .nullable()
      .optional()
      .transform((value) => value || null),
  }),
});
const withPath = validate({
  body: z.object({ path: z.string().nullable().optional(), download: z.boolean().catch(false) }),
});

router.get('/spaces/:spaceId', requirePermission('spaces.view'), async (req, res) => {
  const found = await findSpace(req);
  res.status(200).json({ success: true, data: await describeSpace(found.space, found.owner) });
});

router.post('/spaces/:spaceId/stop', requirePermission('users.stop_spaces'), withReason, async (req, res) => {
  const found = await findSpace(req);
  const { reason } = req.body;

  const wasRunning = Boolean(found.space.running);
  if (wasRunning) {
    await adminStopSpace(found.space.id, { reason: 'admin' });
  } else if (!(await stopSandbox(found.space))) {
    return res.status(200).json({ success: true, message: 'The space was not running' });
  }

  await logAdminAction(req.user, 'space.stop', {
    targetUser: found.owner,
    targetSpaceId: found.space.id,
    details: { name: found.space.name, type: found.space.type, was_running: wasRunning },
    reason,
  });

  res.status(200).json({ success: true, message: 'Space stopped' });
});

router.post('/spaces/:spaceId/lock', requirePermission('moderation.lock'), withReason, async (req, res) => {
  const found = await findSpace(req);
  const { reason } = req.body;

  if (found.space.locked_at) {
    throw new BadRequest('This space is already locked');
  }

  const { machineOff } = await lockSpace(found.space, req.user, reason);
  await logAdminAction(req.user, 'space.lock', {
    targetUser: found.owner,
    targetSpaceId: found.space.id,
    details: {
      name: found.space.name,
      type: found.space.type,
      was_running: Boolean(found.space.running),
      ...(machineOff ? {} : { machine_off: false }),
    },
    reason,
  });

  res.status(200).json({ success: true, message: 'Space locked' });
});

router.post('/spaces/:spaceId/unlock', requirePermission('moderation.lock'), withOptionalReason, async (req, res) => {
  const found = await findSpace(req);
  const { reason } = req.body;

  if (!found.space.locked_at) {
    throw new BadRequest("This space isn't locked");
  }

  await unlockSpace(found.space);
  await logAdminAction(req.user, 'space.unlock', {
    targetUser: found.owner,
    targetSpaceId: found.space.id,
    details: { name: found.space.name, locked_reason: found.space.locked_reason },
    reason,
  });

  res.status(200).json({ success: true, message: 'Space unlocked' });
});

router.post(
  '/spaces/:spaceId/hackatime-stats',
  requireSuperadmin,
  validate({ body: z.object({ excluded: z.boolean('Say whether to exclude the space') }) }),
  async (req, res) => {
    const found = await findSpace(req);
    const { excluded } = req.body;
    await setHackatimeExcluded(found.space.id, excluded);
    await logAdminAction(req.user, excluded ? 'space.hackatime_exclude' : 'space.hackatime_include', {
      targetUser: found.owner,
      targetSpaceId: found.space.id,
      details: { name: found.space.name, type: found.space.type },
    });

    res.status(200).json({
      success: true,
      message: excluded
        ? "This space's time is left out of the Hackatime stats."
        : "This space's time counts in the Hackatime stats again.",
    });
  },
);

router.post('/spaces/:spaceId/files', requirePermission('moderation.files'), withPath, async (req, res) => {
  const found = await findSpace(req);
  const dir = cleanPath(found.space, req.body.path);

  await logAdminAction(req.user, 'space.browse', {
    targetUser: found.owner,
    targetSpaceId: found.space.id,
    details: { path: dir },
  });

  const entries = await listDirectory(found.space, dir);
  res.status(200).json({
    success: true,
    data: { path: dir, parent: parentPath(found.space, dir), entries },
  });
});

router.post('/spaces/:spaceId/file', requirePermission('moderation.files'), withPath, async (req, res) => {
  const found = await findSpace(req);
  const file = cleanPath(found.space, req.body.path);
  const { download } = req.body;

  await logAdminAction(req.user, download ? 'space.download' : 'space.read', {
    targetUser: found.owner,
    targetSpaceId: found.space.id,
    details: { path: file },
  });

  const content = await readSpaceFile(found.space, file, {
    maxBytes: download ? MAX_DOWNLOAD_BYTES : MAX_PREVIEW_BYTES,
  });

  if (download) {
    res.set('Content-Type', 'application/octet-stream');
    res.set('Content-Disposition', `attachment; filename="${path.posix.basename(file).replace(/[^\w.\- ]/g, '_')}"`);
    return res.status(200).send(content);
  }

  res.status(200).json({
    success: true,
    data: looksLikeText(content)
      ? { path: file, text: content.toString('utf8') }
      : { path: file, binary: true, size: content.length },
  });
});

router.post(
  '/spaces/:spaceId/full-access',
  requirePermission('moderation.full_access'),
  withReason,
  async (req, res) => {
    const found = await findSpace(req);
    const { reason } = req.body;

    await logAdminAction(req.user, 'space.full_access', {
      targetUser: found.owner,
      targetSpaceId: found.space.id,
      details: {
        name: found.space.name,
        type: found.space.type,
        was_running: Boolean(found.space.running),
        locked: Boolean(found.space.locked_at),
      },
      reason,
    });

    res.status(200).json({ success: true, data: await openForModeration(found.space) });
  },
);

router.post('/spaces/:spaceId/release', requirePermission('moderation.full_access'), async (req, res) => {
  const found = await findSpace(req);

  if (found.space.running) {
    return res.status(200).json({ success: true, message: 'The owner is using this space, so it was left running' });
  }

  await stopSandbox(found.space);
  await logAdminAction(req.user, 'space.release', {
    targetUser: found.owner,
    targetSpaceId: found.space.id,
  });

  res.status(200).json({ success: true, message: 'Space stopped again' });
});

export default router;
