import { config } from '../lib/config.js';
import { httpRequest } from '../lib/http-client.js';

const GONE = new Set(['user_not_found', 'account_inactive']);

export const slackConfigured = () => Boolean(config.slack.botToken);

export const isSlackId = (value) => typeof value === 'string' && /^[UW][A-Z0-9]{2,30}$/.test(value);

const safeImage = (url) => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
};

export const fetchSlackProfile = async (slackId) => {
  const url = new URL(`${config.slack.apiUrl}/users.info`);
  url.searchParams.set('user', slackId);
  const response = await httpRequest(url.toString(), {
    headers: { Authorization: `Bearer ${config.slack.botToken}` },
    timeoutMs: 8000,
  });
  if (response.status === 429) {
    throw Object.assign(new Error('Slack rate limited the profile lookup'), {
      status: 429,
      retryAfterSeconds: Number(response.headers.get('retry-after')) || 60,
    });
  }
  const data = await response.json().catch(() => null);
  if (!data?.ok) {
    if (GONE.has(data?.error)) return null;
    throw Object.assign(new Error(`Slack answered ${response.status} ${data?.error || 'with no error code'}`), {
      status: response.status,
    });
  }
  if (data.user?.deleted) return null;
  const profile = data.user?.profile || {};
  const name = (profile.display_name || profile.real_name || data.user?.real_name || data.user?.name || '').trim();
  return {
    displayName: name.slice(0, 120) || null,
    avatarUrl: safeImage(profile.image_192 || profile.image_72 || ''),
  };
};
