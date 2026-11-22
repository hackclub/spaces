import express from 'express';
import { requireAuth } from '../auth/auth.middleware.js';
import { describeUserAgent } from '../../lib/user-agent.js';
import { hashToken } from '../../lib/crypto.js';
import { BadRequest, NotFound } from '../../lib/errors.js';
import { listUserSessions, findUserSession, deleteUserSession, deleteOtherSessions } from './sessions.repo.js';

const router = express.Router();

router.get('/sessions', requireAuth, async (req, res) => {
  const { user } = req;

  const currentHash = hashToken(req.authToken);
  const sessions = await listUserSessions(user.id);

  res.json({
    success: true,
    data: sessions.map((session) => ({
      id: session.id,
      device: describeUserAgent(session.user_agent),
      method: session.method,
      created_at: session.created_at,
      expires_at: session.expires_at,
      current: session.token_hash === currentHash
    }))
  });
});

router.delete('/sessions/:id', requireAuth, async (req, res) => {
  const { user } = req;

  const sessionId = Number.parseInt(req.params.id, 10);
  if (!Number.isSafeInteger(sessionId)) {
    throw new BadRequest('Invalid session');
  }

  const current = await findUserSession(user.id, sessionId);
  if (!current) {
    throw new NotFound('That session has already ended');
  }
  if (current.token_hash === hashToken(req.authToken)) {
    throw new BadRequest('Use Sign out to end the session you are using');
  }

  await deleteUserSession(user.id, sessionId);
  res.json({ success: true });
});

router.post('/sessions/sign-out-others', requireAuth, async (req, res) => {
  const ended = await deleteOtherSessions(req.user.id, req.authToken);
  res.json({ success: true, data: { ended } });
});

export default router;
