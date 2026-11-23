import express from 'express';
import { Unauthorized } from '../../lib/errors.js';
import { config } from '../../lib/config.js';
import { safeEqual } from '../../lib/crypto.js';
import { stopExpiredSpaces } from '../spaces/auto-stop.service.js';
import { deleteExpiredSessions } from '../sessions/sessions.repo.js';
import { purgeVerificationCodes } from '../auth/verification.service.js';
import { applyRetention } from '../admin/retention.service.js';
import { rebuildTemplates } from '../spaces/templates.service.js';
import { spaceConfigs } from '../spaces/catalog.js';
import { refreshSpacesGithub } from '../spaces/space-github.service.js';
import { syncSpacesActivity, typeDeletedSpacesActivity } from '../hackatime/activity.service.js';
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
    logger.error(`Failed to rebuild the ${template.type} template`, { err: template.error });
  }
  const ok = templates.every((result) => result.ok);
  res.status(ok ? 200 : 502).json({ success: ok, data: { templates } });
});

router.get('/hackatime', requireCronSecret, async (req, res) => {
  const lookbackHours = new Date().getUTCHours() === 4 ? 48 : 3;
  const summary = await syncSpacesActivity({ lookbackMs: lookbackHours * 60 * 60 * 1000 });
  const deletedSpaceTypes = await typeDeletedSpacesActivity({ budgetMs: 30 * 1000, limit: 200 });
  res.status(200).json({ success: true, data: { lookbackHours, ...summary, deletedSpaceTypes } });
});

router.get('/github', requireCronSecret, async (req, res) => {
  const summary = await refreshSpacesGithub();
  const ok = summary.failed === 0;
  res.status(ok ? 200 : 502).json({ success: ok, data: summary });
});

router.get('/retention', requireCronSecret, async (req, res) => {
  res.status(200).json({ success: true, data: { deleted: await applyRetention() } });
});

export default router;
