export const ME = {
  username: 'ada',
  email: 'ada@example.com',
  is_admin: true,
  is_superadmin: true,
  permissions: [],
  grantable_roles: [],
  viewing_as: null,
  hackatime_prompt: false,
  hackclub_id: 'U123',
  hackclub_verification_status: 'verified_eligible',
};

export const staffWith = (...permissions) => ({ ...ME, is_superadmin: false, permissions });

export const person = (id, username, fields = {}) => ({
  id,
  username,
  email: `${username}@example.com`,
  max_spaces: 10,
  max_running: 1,
  max_storage_gb: 30,
  beta_access: false,
  is_superadmin: false,
  suspended_at: null,
  suspended_reason: null,
  roles: [],
  hackclub_verification_status: 'verified_eligible',
  hackclub_linked: true,
  club_leader: false,
  in_club: false,
  spaceCount: 2,
  runningCount: 0,
  storageBytes: 0,
  last_active: null,
  ...fields,
});

export const space = (id, name, owner, fields = {}) => ({
  id,
  name,
  type: 'code-server',
  sandbox_name: `space-${id}`,
  running: false,
  started_at: null,
  last_opened_at: null,
  created_at: '2026-12-01T10:00:00.000Z',
  is_favorite: false,
  locked_at: null,
  locked_reason: null,
  hackatime_excluded: false,
  user_id: owner.id,
  username: owner.username,
  email: owner.email,
  ...fields,
});

const page = (rows, extra) => ({
  success: true,
  data: rows,
  next_cursor: null,
  summary: { matching: rows.length, total: rows.length, ...extra },
});

/**
 * @param {import('@playwright/test').Page} browserPage
 * @param {string} path
 * @param {{
 *   me?: object,
 *   users?: object[],
 *   spaces?: object[],
 *   answers?: Record<string, (request: { params: URLSearchParams, body: any }) => any>,
 * }} [options]
 */
export const openAdminPanel = async (browserPage, path, { me = ME, users = [], spaces = [], answers = {} } = {}) => {
  const calls = [];
  const known = {
    'GET /users/me': () => ({ success: true, data: me }),
    'GET /admin/users': () => page(users, { roles: [] }),
    'GET /admin/spaces': () => page(spaces, { types: ['code-server'] }),
    ...answers,
  };
  await browserPage.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const { pathname, searchParams: params } = new URL(request.url());
    const call = `${request.method()} ${pathname.replace('/api/v1', '')}`;
    const body = request.postDataJSON();
    calls.push({ call, params: Object.fromEntries(params), body });
    const answer = (await known[call]?.({ params, body })) ?? { status: 404, success: false, message: 'Not found' };
    const { status = 200, ...json } = answer;
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(json) });
  });
  await browserPage.goto(path);
  return { calls, callsTo: (call) => calls.filter((made) => made.call === call) };
};
