import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { unpackZip, uploadedZip } from '../../space-runtime/desktop/unpack.mjs';

const ULTRA_LIBRARIAN_ZIP = Buffer.from(
  'UEsDBBQAAAAIAAAAIVxt9yPSFAAAABIAAAAnAAAAS2lDQUR2Ni9mb290cHJpbnRzLnByZXR0eS9OMTYua2ljYWRfbW9k00jLzy8pKMrMK1FQ8jM0U9LkAgBQSwMEFAAAAAgAAAAhXFHzu2AVAAAAEwAAABYAAABLaUNBRHY2L3BhcnQua2ljYWRfc3lt08jOTE5MiS+uzE3Kz4nPyUzS5AIAUEsDBBQAAAAIAAAAIVx6em/tBQAAAAMAAAAKAAAAcmVhZG1lLnR4dMvI5AIAUEsBAhQAFAAAAAgAAAAhXG33I9IUAAAAEgAAACcAAAAAAAAAAAAAAIABAAAAAEtpQ0FEdjYvZm9vdHByaW50cy5wcmV0dHkvTjE2LmtpY2FkX21vZFBLAQIUABQAAAAIAAAAIVxR87tgFQAAABMAAAAWAAAAAAAAAAAAAACAAVkAAABLaUNBRHY2L3BhcnQua2ljYWRfc3ltUEsBAhQAFAAAAAgAAAAhXHp6b+0FAAAAAwAAAAoAAAAAAAAAAAAAAIABogAAAHJlYWRtZS50eHRQSwUGAAAAAAMAAwDRAAAAzwAAAAAA',
  'base64',
);

const url = new URL('http://localhost/api/upload');
const upload = (name, headers = {}) => ({
  method: 'POST',
  headers: { 'x-upload-path': encodeURIComponent(name), ...headers },
});

test('only a finished zip upload inside the home folder is unpacked', () => {
  const home = path.resolve('/config');
  const found = (req, where = url) => uploadedZip(req, where, home);

  assert.equal(found(upload('ul_CD4017BE (1).zip')), path.join(home, 'ul_CD4017BE (1).zip'));
  assert.equal(found(upload('Projects/Part.ZIP')), path.join(home, 'Projects', 'Part.ZIP'));
  assert.equal(found(upload('big.zip', { 'x-upload-id': 'a' })), null);
  assert.equal(found(upload('big.zip', { 'x-upload-id': 'a', 'x-upload-final': '1' })), path.join(home, 'big.zip'));

  assert.equal(found(upload('board.kicad_pcb')), null);
  assert.equal(found(upload('.zip')), null);
  assert.equal(found(upload('../outside.zip')), null);
  assert.equal(found(upload('/etc/outside.zip')), null);
  assert.equal(found({ method: 'POST', headers: { 'x-upload-path': '%E0%A4%A.zip' } }), null);
  assert.equal(found({ ...upload('a.zip'), method: 'GET' }), null);
  assert.equal(found(upload('a.zip'), new URL('http://localhost/other')), null);
  assert.equal(uploadedZip(upload('a.zip'), url, ''), null);
});

const noUnzip = spawnSync('unzip', ['-v']).status === 0 ? false : 'unzip is not installed';

describe('unpacking an uploaded zip', { skip: noUnzip }, () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'spaces-unpack-'));
  const zip = path.join(home, 'ul_CD4017BE.zip');
  after(() => fs.rmSync(home, { recursive: true, force: true }));

  test('it becomes a folder next to the zip, and never replaces one that is there', async () => {
    fs.writeFileSync(zip, ULTRA_LIBRARIAN_ZIP);

    const first = await unpackZip(zip);
    assert.equal(first, path.join(home, 'ul_CD4017BE'));
    assert.equal(
      fs.readFileSync(path.join(first, 'KiCADv6', 'footprints.pretty', 'N16.kicad_mod'), 'utf8'),
      '(footprint "N16")\n',
    );
    assert.equal(await unpackZip(zip), path.join(home, 'ul_CD4017BE-1'));
    assert.deepEqual(fs.readdirSync(home).sort(), ['ul_CD4017BE', 'ul_CD4017BE-1', 'ul_CD4017BE.zip']);
  });

  test('a file that is not really a zip leaves nothing behind', async () => {
    const fake = path.join(home, 'fake.zip');
    fs.writeFileSync(fake, 'not a zip');
    await assert.rejects(unpackZip(fake), /not a zip/);
    assert.equal(fs.existsSync(path.join(home, 'fake')), false);
    assert.equal(
      fs.readdirSync(home).some((name) => name.startsWith('.unpacking')),
      false,
    );
  });
});

test('a zip that would unpack to more than 2 GB is refused before unpacking', async () => {
  const calls = [];
  const run = async (args) => {
    calls.push(args[0]);
    return { code: 0, output: '3 files, 3000000000 bytes uncompressed, 100 bytes compressed:  99.9%' };
  };
  await assert.rejects(unpackZip('/config/bomb.zip', { run }), /too big/);
  assert.deepEqual(calls, ['-Zt']);
});
