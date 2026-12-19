import express from 'express';
import { BadRequest, Unauthorized } from '../../lib/errors.js';
import { config } from '../../lib/config.js';
import { safeEqual } from '../../lib/crypto.js';
import { stopExpiredSpaces } from '../spaces/auto-stop.service.js';
import { deleteExpiredSessions } from '../sessions/sessions.repo.js';
import { purgeVerificationCodes } from '../auth/verification.service.js';
import { applyRetention } from '../admin/retention.service.js';
import { stopEndedEventSpaces } from '../events/access-end.service.js';
import { buildTemplate, rebuildTemplates } from '../spaces/templates.service.js';
import { isOfferedRegion } from '../spaces/regions.js';
import { spaceConfigs } from '../spaces/catalog.js';
import { syncSpacesActivity, typeDeletedSpacesActivity } from '../hackatime/activity.service.js';
import { syncSlackProfiles } from '../users/slack-profile.service.js';
import { logger } from '../../lib/logger.js';

const router = express.Router();

const requireCronSecret = (req, res, next) => {
  const cronSecret = config.cronSecret;

  if (!cronSecret || !safeEqual(req.headers.authorization || '', `Bearer ${cronSecret}`)) {
    throw new Unauthorized('Unauthorized');
  }

  next();
};

router.get('/auto-stop', requireCronSecret, async (req, res) => {
  const summary = await stopExpiredSpaces();
  const expiredSessions = await deleteExpiredSessions();
  const verificationCodes = await purgeVerificationCodes();
  res.status(200).json({ success: true, data: { ...summary, expiredSessions, verificationCodes } });
});

router.get('/templates', requireCronSecret, async (req, res) => {
  const templates = await rebuildTemplates(spaceConfigs);
  for (const template of templates.filter((result) => !result.ok)) {
    logger.error(`Failed to rebuild the ${template.type} template in ${template.region}`, { err: template.error });
  }
  const ok = templates.every((result) => result.ok);
  res.status(ok ? 200 : 502).json({ success: ok, data: { templates } });
});

router.get('/templates/build', requireCronSecret, async (req, res) => {
  const type = String(req.query.type ?? '');
  const region = String(req.query.region ?? '');
  if (spaceConfigs[type]?.kind !== 'gui' || !isOfferedRegion(region)) {
    throw new BadRequest('Give a desktop space type and a region');
  }
  res.status(200).json({ success: true, data: await buildTemplate(type, spaceConfigs[type], region) });
});

router.get('/hackatime', requireCronSecret, async (req, res) => {
  const lookbackHours = new Date().getUTCHours() === 4 ? 48 : 3;
  const summary = await syncSpacesActivity({ lookbackMs: lookbackHours * 60 * 60 * 1000 });
  const deletedSpaceTypes = await typeDeletedSpacesActivity({ budgetMs: 30 * 1000, limit: 200 });
  res.status(200).json({ success: true, data: { lookbackHours, ...summary, deletedSpaceTypes } });
});

router.get('/slack', requireCronSecret, async (req, res) => {
  res.status(200).json({ success: true, data: await syncSlackProfiles() });
});

router.get('/event-access', requireCronSecret, async (req, res) => {
  res.status(200).json({ success: true, data: await stopEndedEventSpaces() });
});

router.get('/retention', requireCronSecret, async (req, res) => {
  res.status(200).json({ success: true, data: { deleted: await applyRetention() } });
});

export default router;
