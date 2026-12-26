import http from 'node:http';

export const startHackClubAuth = async () => {
  const people = new Map();

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const answer = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (req.url === '/oauth/token') {
      const code = new URLSearchParams(Buffer.concat(chunks).toString()).get('code');
      return people.has(code) ? answer(200, { access_token: code }) : answer(400, { error: 'invalid_grant' });
    }
    if (req.url === '/api/v1/me') {
      return answer(200, { identity: people.get(String(req.headers.authorization).slice('Bearer '.length)) });
    }
    return answer(404, {});
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  Object.assign(process.env, {
    HACKCLUB_AUTH_URL: `http://127.0.0.1:${port}`,
    HACKCLUB_CLIENT_ID: 'test-client',
    HACKCLUB_CLIENT_SECRET: 'test-client-secret',
    HACKCLUB_REDIRECT_URI: 'http://localhost:5173/api/v1/oauth/hackclub/callback',
  });

  const cookiesOf = (response) => response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]);

  /**
   * @param {string} baseUrl
   * @param {{ id: string, email: string }} person
   * @param {Record<string, string>} [headers]
   */
  const signIn = async (baseUrl, { id, email }, headers = {}) => {
    people.set(id, { id, primary_email: email, first_name: 'Test', verification_status: 'verified_eligible' });
    const started = await fetch(`${baseUrl}/oauth/hackclub/login`, { headers, redirect: 'manual' });
    const target = new URL(started.headers.get('location'), baseUrl);
    const state = target.searchParams.get('state');
    if (!state) return { started, finished: null, cookies: [] };
    const finished = await fetch(`${baseUrl}/oauth/hackclub/callback?code=${id}&state=${state}`, {
      headers: { ...headers, cookie: cookiesOf(started).join('; ') },
      redirect: 'manual',
    });
    return { started, finished, cookies: finished.headers.getSetCookie() };
  };

  return { signIn, stop: () => new Promise((resolve) => server.close(resolve)) };
};
