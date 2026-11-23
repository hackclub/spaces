import { decryptToken, fetchHackatimeKey, readHackatimeKey, sealHackatimeKey } from '../../integrations/hackatime.js';
import { updateHackatimeKey, dropHackatimeToken } from './oauth.repo.js';
import { logger } from '../../lib/logger.js';

export const currentHackatimeKey = async (user) => {
  const storedKey = readHackatimeKey(user?.hackatime_api_key);
  const accessToken = decryptToken(user?.hackatime_token);
  if (!accessToken) return storedKey;

  try {
    const key = await fetchHackatimeKey(accessToken, 5000);
    if (key !== storedKey) {
      await updateHackatimeKey(user.id, sealHackatimeKey(key));
    }
    return key;
  } catch (err) {
    if (err.status === 401) {
      await dropHackatimeToken(user.id);
    } else {
      logger.error(`Failed to refresh the Hackatime key of user ${user.id}`, { err });
    }
    return storedKey;
  }
};
