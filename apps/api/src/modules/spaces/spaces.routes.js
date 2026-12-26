import express from 'express';
import { createSpace, startSpace, stopSpace, deleteSpace } from './lifecycle.service.js';
import { spaceVisitorFor } from '../sessions/sessions.service.js';
import { getSpaceStatus, getUserSpaces, spaceOpenLink, lockedError } from './spaces.service.js';
import { availableSpaceTypes, spaceConfigs } from './catalog.js';
import { betaOverrides } from './type-settings.repo.js';
import { readyTemplateRegions, templateVersions } from './templates.service.js';
import { countryFromRequest, regionFromRequest, regionList } from './regions.js';
import { findOwnedSpace, toggleOwnedFavorite, renameOwnedSpace } from './spaces.repo.js';
import { spaceOpsLimiter } from '../../lib/http/rate-limit.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { BadRequest, Conflict, NotFound } from '../../lib/errors.js';
import { idParam, validate } from '../../lib/http/validate.js';
import { z } from '../../lib/schemas.js';

const router = express.Router();

router.param('spaceId', idParam('Invalid space ID'));

router.use(requireAuth);

const sendResult = (res, { message, ...data }) => res.json({ success: true, message, data });

const newSpace = z.object({
  type: z.string({ error: ({ input }) => (input == null ? 'Missing space type' : 'Invalid space type') }),
  name: z.string('The name must be text').nullish(),
  repo: z.string('Use a GitHub repo link like https://github.com/you/project').nullish(),
  region: z.string('Unknown server location').nullish(),
});

router.post(['/', '/create'], spaceOpsLimiter, validate({ body: newSpace }), async (req, res) => {
  const { type, name, repo, region } = req.body;
  sendResult(
    res,
    await createSpace(req.user, type, name, repo, region ?? regionFromRequest(req), {
      country: countryFromRequest(req),
    }),
  );
});

router.post(['/:spaceId/start', '/start/:spaceId'], spaceOpsLimiter, async (req, res) => {
  sendResult(res, await startSpace(req.user, req.params.spaceId, { country: countryFromRequest(req) }));
});

router.post(['/:spaceId/stop', '/stop/:spaceId'], spaceOpsLimiter, async (req, res) => {
  sendResult(res, await stopSpace(req.user, req.params.spaceId));
});

router.get(['/:spaceId/status', '/status/:spaceId'], spaceOpsLimiter, async (req, res) => {
  res.json({ success: true, data: await getSpaceStatus(req.user, req.params.spaceId) });
});

router.get('/types', async (req, res) => {
  const { user } = req;
  const suggestedRegion = regionFromRequest(req);
  const [readyRegions, versions, betas] = await Promise.all([
    readyTemplateRegions(spaceConfigs).catch(() => new Map()),
    templateVersions(spaceConfigs).catch(() => new Map()),
    betaOverrides(),
  ]);
  res.json({
    success: true,
    data: {
      types: availableSpaceTypes(user, { readyRegions, versions, region: suggestedRegion, betas }),
      regions: regionList(),
      suggestedRegion,
    },
  });
});

router.get(['/', '/list'], async (req, res) => {
  const spaces = await getUserSpaces(req.user);
  res.json({ success: true, data: { spaces } });
});

router.delete(['/:spaceId', '/delete/:spaceId'], spaceOpsLimiter, async (req, res) => {
  sendResult(res, await deleteSpace(req.user, req.params.spaceId));
});

const unchangedSpaceError = async (userId, spaceId, action) => {
  const space = await findOwnedSpace(userId, spaceId);
  return space?.locked_at ? lockedError(space, action) : new NotFound('Space not found');
};

router.post('/:spaceId/favorite', async (req, res) => {
  const { spaceId } = req.params;
  const { user } = req;

  const updated = await toggleOwnedFavorite(user.id, spaceId);
  if (!updated) throw await unchangedSpaceError(user.id, spaceId, 'changed');

  res.json({ success: true, data: { is_favorite: updated.is_favorite } });
});

router.post('/:spaceId/open', spaceOpsLimiter, async (req, res) => {
  const { user } = req;

  const result = await spaceOpenLink(req.params.spaceId, user, spaceVisitorFor(req));
  if (result.needsRestart) {
    throw new Conflict(
      'This space needs a restart before it can open with the new sign-in. Stop it, then start it again.',
      {
        code: 'needs_restart',
        data: { reason: 'needs_restart' },
      },
    );
  }
  res.json({ success: true, data: { url: result.url } });
});

const renameSpace = async (req, res) => {
  const { spaceId } = req.params;
  const { user } = req;

  const name = typeof req.body.name === 'string' ? req.body.name.trim().replace(/\s+/g, ' ') : '';
  if (!name || name.length > 64) {
    throw new BadRequest('Give your space a name of up to 64 characters.');
  }

  const updated = await renameOwnedSpace(user.id, spaceId, name);
  if (!updated) throw await unchangedSpaceError(user.id, spaceId, 'renamed');

  res.json({ success: true, data: { name: updated.name } });
};

router.patch('/:spaceId', renameSpace);
router.post('/:spaceId/rename', renameSpace);

export default router;
