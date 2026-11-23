import dotenv from 'dotenv';

dotenv.config();

const env = (name) => process.env[name];

export const config = {
  get nodeEnv() { return env('NODE_ENV'); },
  get isProduction() { return env('NODE_ENV') === 'production'; },
  get port() { return env('PORT') || 3000; },
  get frontendUrl() { return env('FRONTEND_URL'); },
  get pgConnectionString() { return env('PG_CONNECTION_STRING'); },
  get pgPoolMax() { return Number.parseInt(env('PG_POOL_MAX'), 10) || 5; },
  get pgStatementTimeoutMs() { return Number.parseInt(env('PG_STATEMENT_TIMEOUT_MS'), 10) || 30000; },
  get cronSecret() { return env('CRON_SECRET'); },
  get spacesCreationPaused() { return env('SPACES_CREATION_PAUSED') === 'true'; },
  get sandboxVcpus() { return Number.parseInt(env('SANDBOX_VCPUS'), 10) || 2; },
  get verificationCodePepper() { return env('VERIFICATION_CODE_PEPPER'); },
  get spacesTicketKey() { return env('SPACES_TICKET_KEY'); },

  airtable: {
    get apiKey() { return env('AIRTABLE_API_KEY'); },
    get baseId() { return env('AIRTABLE_BASE_ID'); }
  },

  clubsApi: {
    get apiKey() { return env('HACKCLUB_CLUBS_API_KEY'); }
  },

  hackclubAuth: {
    get clientId() { return env('HACKCLUB_CLIENT_ID'); },
    get clientSecret() { return env('HACKCLUB_CLIENT_SECRET'); },
    get redirectUri() { return env('HACKCLUB_REDIRECT_URI'); }
  },

  hackatime: {
    get url() { return env('HACKATIME_URL') || 'https://hackatime.hackclub.com'; },
    get clientId() { return env('HACKATIME_CLIENT_ID'); },
    get clientSecret() { return env('HACKATIME_CLIENT_SECRET'); },
    get redirectUri() { return env('HACKATIME_REDIRECT_URI'); },
    get tokenKey() { return env('HACKATIME_TOKEN_KEY'); },
    get adminKey() { return env('HACKATIME_ADMIN_KEY'); }
  },

  github: {
    get url() { return env('GITHUB_URL') || 'https://github.com'; },
    get apiUrl() { return env('GITHUB_API_URL') || 'https://api.github.com'; },
    get clientId() { return env('GITHUB_APP_CLIENT_ID'); },
    get clientSecret() { return env('GITHUB_APP_CLIENT_SECRET'); },
    get appSlug() { return env('GITHUB_APP_SLUG'); },
    get redirectUri() { return env('GITHUB_REDIRECT_URI'); },
    get tokenKey() { return env('GITHUB_TOKEN_KEY'); }
  },

  vercel: {
    get token() { return env('VERCEL_TOKEN'); },
    get teamId() { return env('VERCEL_TEAM_ID'); },
    get projectId() { return env('VERCEL_PROJECT_ID'); },
    get gitCommitSha() { return env('VERCEL_GIT_COMMIT_SHA'); }
  }
};
