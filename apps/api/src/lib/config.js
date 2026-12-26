const env = (name) => process.env[name];

export const config = {
  get nodeEnv() {
    return env('NODE_ENV');
  },
  get logLevel() {
    return env('LOG_LEVEL') || 'info';
  },
  get isProduction() {
    return env('NODE_ENV') === 'production';
  },
  get port() {
    return env('PORT') || 3000;
  },
  get frontendUrl() {
    return env('FRONTEND_URL');
  },
  get pgConnectionString() {
    return env('PG_CONNECTION_STRING');
  },
  get pgPoolMax() {
    return Number.parseInt(env('PG_POOL_MAX'), 10) || 5;
  },
  get pgStatementTimeoutMs() {
    return Number.parseInt(env('PG_STATEMENT_TIMEOUT_MS'), 10) || 30000;
  },
  get cronSecret() {
    return env('CRON_SECRET');
  },
  get spacesCreationPaused() {
    return env('SPACES_CREATION_PAUSED') === 'true';
  },
  get sandboxVcpus() {
    return Number.parseInt(env('SANDBOX_VCPUS'), 10) || 2;
  },
  get verificationCodePepper() {
    return env('VERIFICATION_CODE_PEPPER');
  },
  get spacesTicketKey() {
    return env('SPACES_TICKET_KEY');
  },

  airtable: {
    get apiKey() {
      return env('AIRTABLE_API_KEY');
    },
    get baseId() {
      return env('AIRTABLE_BASE_ID');
    },
  },

  clubsApi: {
    get apiKey() {
      return env('HACKCLUB_CLUBS_API_KEY');
    },
  },

  hackclubAuth: {
    get url() {
      return env('HACKCLUB_AUTH_URL') || 'https://auth.hackclub.com';
    },
    get clientId() {
      return env('HACKCLUB_CLIENT_ID');
    },
    get clientSecret() {
      return env('HACKCLUB_CLIENT_SECRET');
    },
    get redirectUri() {
      return env('HACKCLUB_REDIRECT_URI');
    },
  },

  hackatime: {
    get url() {
      return env('HACKATIME_URL') || 'https://hackatime.hackclub.com';
    },
    get clientId() {
      return env('HACKATIME_CLIENT_ID');
    },
    get clientSecret() {
      return env('HACKATIME_CLIENT_SECRET');
    },
    get redirectUri() {
      return env('HACKATIME_REDIRECT_URI');
    },
    get tokenKey() {
      return env('HACKATIME_TOKEN_KEY');
    },
    get adminKey() {
      return env('HACKATIME_ADMIN_KEY');
    },
  },

  github: {
    get url() {
      return env('GITHUB_URL') || 'https://github.com';
    },
    get apiUrl() {
      return env('GITHUB_API_URL') || 'https://api.github.com';
    },
    get clientId() {
      return env('GITHUB_CLIENT_ID');
    },
    get clientSecret() {
      return env('GITHUB_CLIENT_SECRET');
    },
    get redirectUri() {
      return env('GITHUB_REDIRECT_URI');
    },
    get tokenKey() {
      return env('GITHUB_TOKEN_KEY');
    },
  },

  slack: {
    get apiUrl() {
      return (env('SLACK_API_URL') || 'https://slack.com/api').replace(/\/+$/, '');
    },
    get botToken() {
      return env('SLACK_BOT_TOKEN');
    },
  },

  vercel: {
    get token() {
      return env('VERCEL_TOKEN');
    },
    get teamId() {
      return env('VERCEL_TEAM_ID');
    },
    get projectId() {
      return env('VERCEL_PROJECT_ID');
    },
    get gitCommitSha() {
      return env('VERCEL_GIT_COMMIT_SHA');
    },
  },
};

const REQUIRED = ['PG_CONNECTION_STRING'];

const REQUIRED_IN_PRODUCTION = [
  'FRONTEND_URL',
  'CRON_SECRET',
  'AIRTABLE_API_KEY',
  'AIRTABLE_BASE_ID',
  'HACKCLUB_CLIENT_ID',
  'HACKCLUB_CLIENT_SECRET',
  'HACKCLUB_REDIRECT_URI',
  'VERIFICATION_CODE_PEPPER',
  'SPACES_TICKET_KEY',
];

const RECOMMENDED_IN_PRODUCTION = ['HACKCLUB_CLUBS_API_KEY', 'SLACK_BOT_TOKEN'];

const POSITIVE_INTEGERS = ['PORT', 'PG_POOL_MAX', 'PG_STATEMENT_TIMEOUT_MS', 'SANDBOX_VCPUS'];

const URLS = [
  'FRONTEND_URL',
  'HACKCLUB_REDIRECT_URI',
  'HACKCLUB_AUTH_URL',
  'HACKATIME_URL',
  'HACKATIME_REDIRECT_URI',
  'GITHUB_URL',
  'GITHUB_API_URL',
  'GITHUB_REDIRECT_URI',
  'SLACK_API_URL',
];

const ENCRYPTION_KEYS = ['HACKATIME_TOKEN_KEY', 'GITHUB_TOKEN_KEY', 'SPACES_TICKET_KEY'];

const isSet = (name) => Boolean(env(name)?.trim());

const isUrl = (value) => {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

export const checkConfig = () => {
  const production = config.isProduction;
  const required = production ? [...REQUIRED, ...REQUIRED_IN_PRODUCTION] : REQUIRED;
  const problems = [];
  const warnings = [];

  const missing = required.filter((name) => !isSet(name));
  if (missing.length) problems.push(`missing ${missing.join(', ')}`);

  for (const name of POSITIVE_INTEGERS) {
    if (isSet(name) && !/^[1-9][0-9]*$/.test(env(name).trim()))
      problems.push(`${name} must be a positive whole number`);
  }
  for (const name of URLS) {
    if (isSet(name) && !isUrl(env(name).trim())) problems.push(`${name} must be an http or https URL`);
  }
  for (const name of ENCRYPTION_KEYS) {
    if (!isSet(name) || Buffer.from(env(name), 'base64').length === 32) continue;
    if (required.includes(name)) problems.push(`${name} must be 32 bytes of base64`);
    else warnings.push(`${name} is not 32 bytes of base64, so it is ignored`);
  }
  if (production) {
    const unset = RECOMMENDED_IN_PRODUCTION.filter((name) => !isSet(name));
    if (unset.length) warnings.push(`not set: ${unset.join(', ')}`);
  }

  if (problems.length) {
    throw new Error(`Invalid configuration: ${problems.join('; ')}`);
  }
  return warnings;
};
