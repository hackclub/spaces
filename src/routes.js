import express from "express";
import spaces from './modules/spaces/spaces.routes.js';
import users from './modules/users/users.routes.js';
import sessions from './modules/sessions/sessions.routes.js';
import auth from './modules/auth/auth.routes.js';
import clubMembers from './modules/auth/club-member.routes.js';
import admin from './modules/admin/admin.routes.js';
import moderation from './modules/moderation/moderation.routes.js';
import roles from './modules/roles/roles.routes.js';
import hackclubOauth from './modules/oauth/hackclub.routes.js';
import hackatimeOauth from './modules/oauth/hackatime.routes.js';
import githubOauth from './modules/oauth/github.routes.js';
import clubs from './modules/clubs/clubs.routes.js';
import cron from './modules/cron/cron.routes.js';

const router = express.Router();

router.get('/', (req, res) => {
  res.status(200).json({
    message: 'API :3',
  });
});

router.get('/up', (req, res) => {
  res.status(200).json({
    status: 'up',
    service: 'api',
  });
});

router.get('/users/', (req, res) => {
  res.status(200).json({
    message: 'Users API Route',
  });
});

router.use('/spaces/', spaces);
router.use('/users/', users);
router.use('/users/', sessions);
router.use('/users/', auth);
router.use('/users/', clubMembers);
router.use('/admin/moderation/', moderation);
router.use('/admin/roles/', roles);
router.use('/admin/', admin);
router.use('/oauth/hackatime/', hackatimeOauth);
router.use('/oauth/github/', githubOauth);
router.use('/oauth/', hackclubOauth);
router.use('/clubs/', clubs);
router.use('/cron/', cron);

export default router;
