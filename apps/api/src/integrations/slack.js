import { config } from '../lib/config.js';
import { httpRequest } from '../lib/http-client.js';

const NO_USER = new Set(['user_not_found', 'users_not_found']);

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

const profileOf = (user) => {
  if (!user || user.deleted || !isSlackId(user.id)) return null;
  const profile = user.profile || {};
  const name = (profile.display_name || profile.real_name || user.real_name || user.name || '').trim();
  return {
    id: user.id,
    displayName: name.slice(0, 120) || null,
    avatarUrl: safeImage(profile.image_192 || profile.image_72 || ''),
  };
};

const callSlack = async (method, params) => {
  const url = new URL(`${config.slack.apiUrl}/${method}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await httpRequest(url.toString(), {
    headers: { Authorization: `Bearer ${config.slack.botToken}` },
    timeoutMs: 8000,
  });
  if (response.status === 429) {
    throw Object.assign(new Error(`Slack rate limited ${method}`), {
      status: 429,
      retryAfterSeconds: Number(response.headers.get('retry-after')) || 60,
    });
  }
  const data = await response.json().catch(() => null);
  if (data?.ok) return data.user;
  if (NO_USER.has(data?.error)) return null;
  throw Object.assign(new Error(`Slack answered ${method} with ${response.status} ${data?.error || 'no error code'}`), {
    status: response.status,
    code: data?.error || null,
  });
};

export const fetchSlackProfile = async (slackId) => profileOf(await callSlack('users.info', { user: slackId }));

export const findSlackProfileByEmail = async (email) => profileOf(await callSlack('users.lookupByEmail', { email }));
