import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

describe('starting new spaces of a type from its prebuilt image', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;
  let manager;

  const withPermissions = async (permissions) => {
    const user = await api.createUser();
    await api.giveRole(user, await api.createRole({ permissions }));
    return api.signIn(user);
  };

  const setImage = (type, enabled, cookie = manager) =>
    request('POST', `/admin/space-types/${type}/prebuilt-image`, { cookie, body: { enabled } });

  const vsCode = (types) => types.find((type) => type.type === 'code-server');

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
    manager = await withPermissions(['templates.manage', 'beta.manage']);
  });

  after(() => stop?.());

  test('it starts off, needs the space types permission, and only exists for types with an image', async () => {
    const listed = (await request('GET', '/admin/space-types', { cookie: manager })).body.data;
    assert.match(vsCode(listed).prebuiltImage.image, /^code-server:\d+\.\d+\.\d+$/);
    assert.equal(vsCode(listed).prebuiltImage.enabled, false);
    assert.equal(listed.find((type) => type.type === 'linux-desktop').prebuiltImage, null);
    assert.match(listed.find((type) => type.type === 'kicad').prebuiltImage.image, /^kicad-desktop:/);

    assert.equal((await setImage('code-server', true, await withPermissions(['beta.manage']))).status, 403);
    assert.equal((await setImage('linux-desktop', true)).status, 400);
    assert.equal((await setImage('nope', true)).status, 404);

    const intellij = listed.find((type) => type.type === 'intellij');
    assert.deepEqual(
      [intellij.prebuiltImage.enabled, intellij.prebuiltImage.required, intellij.template, intellij.templates],
      [true, true, null, []],
    );
    assert.equal((await setImage('intellij', false)).status, 400);
  });

  test('turning it on and off is kept next to the beta setting and logged', async () => {
    const on = await setImage('code-server', true);
    assert.equal(on.status, 200);
    assert.equal(vsCode(on.body.data).prebuiltImage.enabled, true);

    const beta = await request('POST', '/admin/space-types/code-server/beta', {
      cookie: manager,
      body: { beta: true },
    });
    assert.equal(beta.status, 200);
    assert.equal(vsCode(beta.body.data).prebuiltImage.enabled, true);
    await request('POST', '/admin/space-types/code-server/beta', { cookie: manager, body: { beta: false } });
    assert.equal(vsCode((await setImage('code-server', true)).body.data).prebuiltImage.enabled, true);

    const off = await setImage('code-server', false);
    assert.equal(vsCode(off.body.data).prebuiltImage.enabled, false);
    assert.equal(await api.pg('space_type_settings').where('type', 'code-server').first(), undefined);

    const actions = await api.pg('admin_actions').where('action', 'space_type.prebuilt_image').orderBy('id');
    assert.deepEqual(
      actions.map((action) => (typeof action.details === 'string' ? JSON.parse(action.details) : action.details).to),
      [true, false],
    );
  });

  test('desktop images start as beta only, and one logged switch gives them to everyone', async () => {
    const read = () => request('GET', '/admin/desktop-images', { cookie: manager });
    const setForEveryone = (enabled, cookie = manager) =>
      request('POST', '/admin/desktop-images/for-everyone', { cookie, body: { enabled } });

    assert.deepEqual((await read()).body.data, { forEveryone: false });
    assert.equal((await setForEveryone(true, await withPermissions(['beta.manage']))).status, 403);
    assert.equal((await setForEveryone('yes')).status, 400);

    const on = await setForEveryone(true);
    assert.equal(on.status, 200);
    assert.deepEqual(on.body.data, { forEveryone: true });
    assert.deepEqual((await read()).body.data, { forEveryone: true });
    await setForEveryone(true);
    await setForEveryone(false);
    assert.deepEqual((await read()).body.data, { forEveryone: false });

    const actions = await api.pg('admin_actions').where('action', 'desktop_images.for_everyone').orderBy('id');
    assert.deepEqual(
      actions.map((action) => (typeof action.details === 'string' ? JSON.parse(action.details) : action.details).to),
      [true, false],
    );
  });
});
