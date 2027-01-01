import express from 'express';
import { BadRequest, Unauthorized } from '../../lib/errors.js';
import { config } from '../../lib/config.js';
import { safeEqual } from '../../lib/crypto.js';
import { stopExpiredSpaces } from '../spaces/auto-stop.service.js';
import { stopHiddenMachines } from '../spaces/hidden-machines.service.js';
import { removeUnfinishedSpaces } from '../spaces/unfinished-spaces.service.js';
import { testSpaces } from '../spaces/space-tests.service.js';
import { syncStoredSizes } from '../spaces/storage.service.js';
import { deleteExpiredSessions } from '../sessions/sessions.repo.js';
import { deleteExpiredRateLimits } from '../../lib/http/rate-limit-store.js';
import { purgeVerificationCodes } from '../auth/verification.service.js';
import { applyRetention } from '../admin/retention.service.js';
import { stopEndedEventSpaces } from '../events/access-end.service.js';
import { buildTemplate, hasTemplates, rebuildAndLog, rebuildTemplates } from '../spaces/templates.service.js';
import { isOfferedRegion } from '../spaces/regions.js';
import { spaceConfigs } from '../spaces/catalog.js';
import { syncSpacesActivity, typeDeletedSpacesActivity } from '../hackatime/activity.service.js';
import { syncSlackProfiles } from '../users/slack-profile.service.js';
import { findUserById } from '../users/users.repo.js';
import { logger } from '../../lib/logger.js';
import { watchStep } from '../../lib/slow-steps.js';

const router = express.Router();
const autoStopLog = logger.child({ job: 'auto-stop' });

const requireCronSecret = (req, res, next) => {
  const cronSecret = config.cronSecret;

  if (!cronSecret || !safeEqual(req.headers.authorization || '', `Bearer ${cronSecret}`)) {
    throw new Unauthorized('Unauthorized');
  }

  next();
};

router.get('/auto-stop', requireCronSecret, async (req, res) => {
  const summary = await stopExpiredSpaces();
  const [hiddenMachines, unfinishedSpaces] = await Promise.all([
    stopHiddenMachines(),
    watchStep(autoStopLog, 'remove unfinished spaces', removeUnfinishedSpaces),
  ]);
  const expiredSessions = await watchStep(autoStopLog, 'delete expired sessions', deleteExpiredSessions);
  const verificationCodes = await watchStep(autoStopLog, 'delete old codes', purgeVerificationCodes);
  const rateLimits = await watchStep(autoStopLog, 'delete expired rate limits', deleteExpiredRateLimits);
  res.status(200).json({
    success: true,
    data: { ...summary, hiddenMachines, unfinishedSpaces, expiredSessions, verificationCodes, rateLimits },
  });
});

router.get('/test-spaces', requireCronSecret, async (req, res) => {
  res.status(200).json({ success: true, data: await testSpaces() });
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
  if (!hasTemplates(spaceConfigs[type]) || !isOfferedRegion(region)) {
    throw new BadRequest('Give a space type with templates and a region');
  }
  res.status(200).json({ success: true, data: await buildTemplate(type, spaceConfigs[type], region) });
});

router.get('/templates/rebuild', requireCronSecret, async (req, res) => {
  const only = req.query.type ? String(req.query.type) : null;
  const userId = Number(req.query.user);
  const user = Number.isSafeInteger(userId) && userId > 0 ? await findUserById(userId) : null;
  if (!user || (only && !hasTemplates(spaceConfigs[only]))) {
    throw new BadRequest('Give the user who asked, and a space type with templates or none');
  }

  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.flushHeaders();
  const results = await rebuildAndLog(spaceConfigs, { only, user }).catch((err) => {
    logger.error('Failed to rebuild the templates', { err });
    return [];
  });
  const ok = results.length > 0 && results.every((result) => result.ok);
  res.end(JSON.stringify({ success: ok, data: { results } }));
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

router.get('/storage', requireCronSecret, async (req, res) => {
  res.status(200).json({ success: true, data: await syncStoredSizes() });
});

router.get('/retention', requireCronSecret, async (req, res) => {
  res.status(200).json({ success: true, data: { deleted: await applyRetention() } });
});

export default router;
