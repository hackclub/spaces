import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

describe('tracing a space address', { skip: needsDatabase }, () => {
  let api;
  let runs;
  let lifecycle;
  let request;
  let stop;
  let staffCookie;
  let owner;

  const trace = (url, cookie = staffCookie) =>
    request('GET', `/admin/space-addresses?url=${encodeURIComponent(url)}`, { cookie });

  const startAt = async (space, accessUrl) => {
    await runs.recordRunStart(space, { country: 'DE', accessUrl });
    await api.pg('spaces').where('id', space.id).update({ access_url: accessUrl, running: true });
  };

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    runs = await import('../../src/modules/spaces/space-runs.repo.js');
    lifecycle = await import('../../src/modules/spaces/lifecycle.service.js');
    ({ request, stop } = await api.startApi());
    staffCookie = await api.signIn(await api.createUser({ is_superadmin: true }));
    owner = await api.createUser();
  });

  after(() => stop?.());

  test('an old address still leads to its owner after a restart', async () => {
    const space = await api.createSpace(owner);
    await startAt(space, 'https://sb-first.vercel.run');
    await startAt(space, 'https://sb-second.vercel.run');

    const { status, body } = await trace('https://sb-first.vercel.run/login?next=/bank#top');

    assert.equal(status, 200);
    assert.equal(body.data.hostname, 'sb-first.vercel.run');
    assert.equal(body.data.runs.length, 1);
    const [run] = body.data.runs;
    assert.equal(run.space_id, space.id);
    assert.equal(run.username, owner.username);
    assert.equal(run.email, owner.email);
    assert.equal(run.sandbox_name, space.sandbox_name);
    assert.equal(run.space_exists, true);
    assert.ok(run.stopped_at);
  });

  test('a deleted space keeps its address, number and name', async () => {
    const space = await api.createSpace(owner, { name: 'gone', sandbox_name: 'space-gone' });
    await startAt(space, 'https://sb-gone.vercel.run');
    await lifecycle.deleteSpace(owner, space.id);

    const [run] = (await trace('sb-gone.vercel.run')).body.data.runs;

    assert.equal(run.space_id, space.id);
    assert.equal(run.space_name, 'gone');
    assert.equal(run.space_exists, false);
    assert.ok(run.deleted_at);
    assert.equal(run.stop_reason, 'deleted');
    assert.equal(run.username, owner.username);
  });

  test('capitals and defanged addresses from abuse reports work too', async () => {
    const space = await api.createSpace(owner, { sandbox_name: 'space-report' });
    await startAt(space, 'https://sb-report.vercel.run');

    for (const url of [
      'HTTPS://SB-Report.Vercel.Run/x',
      'hxxps://sb-report[.]vercel[.]run/x',
      ' sb-report.vercel.run ',
    ]) {
      assert.equal((await trace(url)).body.data.runs[0]?.space_id, space.id, url);
    }
  });

  test('an address nobody used finds nothing, and other text is refused', async () => {
    assert.deepEqual((await trace('https://nobody.vercel.run')).body.data.runs, []);
    assert.equal((await trace('robot arm')).status, 400);
    assert.equal((await trace('')).status, 400);
  });

  test('it needs the spaces permission, and hides emails without the users permission', async () => {
    const space = await api.createSpace(owner, { sandbox_name: 'space-masked' });
    await startAt(space, 'https://sb-masked.vercel.run');
    const viewer = await api.createUser();
    await api.giveRole(viewer, await api.createRole({ permissions: ['spaces.view'] }));
    const other = await api.createUser();
    await api.giveRole(other, await api.createRole({ permissions: ['stats.view'] }));

    const seen = await trace('sb-masked.vercel.run', await api.signIn(viewer));
    assert.equal(seen.status, 200);
    assert.notEqual(seen.body.data.runs[0].email, owner.email);
    assert.equal((await trace('sb-masked.vercel.run', await api.signIn(other))).status, 403);
  });

  test('records of deleted spaces go after a year, and with their account', async () => {
    const { applyRetention } = await import('../../src/modules/admin/retention.service.js');
    const person = await api.createUser();
    const old = await api.createSpace(person, { sandbox_name: 'space-old' });
    const recent = await api.createSpace(person, { sandbox_name: 'space-recent' });
    await lifecycle.deleteSpace(person, old.id);
    await lifecycle.deleteSpace(person, recent.id);
    await api
      .pg('deleted_spaces')
      .where('space_id', old.id)
      .update({ deleted_at: new Date(Date.now() - 366 * 24 * 60 * 60 * 1000) });

    assert.equal((await applyRetention()).deletedSpaces, 1);
    const left = () => api.pg('deleted_spaces').where('user_id', person.id).pluck('space_id');
    assert.deepEqual(await left(), [recent.id]);

    await api.pg('users').where('id', person.id).del();
    assert.deepEqual(await left(), []);
  });
});
