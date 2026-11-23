import { createPkcePair, randomHex, safeEqual } from '../../lib/crypto.js';
import { deleteStatesOlderThan, insertState, takeState } from './oauth.repo.js';

const STATE_TTL_MS = 10 * 60 * 1000;
const STATE_FIELDS = ['mode', 'user_id', 'code_verifier', 'created_at'];

export const createOAuthFlow = ({ cookie, path, modes }) => {
  const cookieOptions = {
    httpOnly: true,
    sameSite: 'lax',
    secure: true,
    path,
    maxAge: STATE_TTL_MS,
  };

  const start = async (res, { authorizeUrl, mode = modes[0], userId = null }) => {
    await deleteStatesOlderThan(new Date(Date.now() - STATE_TTL_MS));

    const state = randomHex(32);
    const { codeVerifier, codeChallenge } = createPkcePair();

    await insertState({
      state,
      mode,
      user_id: userId,
      code_verifier: codeVerifier,
      created_at: new Date(),
    });

    res.cookie(cookie, state, cookieOptions);
    return authorizeUrl({ state, codeChallenge });
  };

  const complete = async (req, res) => {
    const { code, state } = req.query;

    if (typeof code !== 'string' || !safeEqual(req.cookies?.[cookie], state)) {
      return { error: 'invalid_state' };
    }
    res.clearCookie(cookie, cookieOptions);

    const stateRow = await takeState(state, modes, STATE_FIELDS);

    if (!stateRow || Date.now() - new Date(stateRow.created_at).getTime() > STATE_TTL_MS) {
      return { error: 'state_expired' };
    }

    return { code, stateRow };
  };

  return { start, complete };
};
