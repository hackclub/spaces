import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../../space-runtime/images/code-server/apply-defaults.cjs', import.meta.url));

const settingsDir = (settings) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spaces-defaults-'));
  if (settings !== undefined) fs.writeFileSync(path.join(dir, 'settings.json'), settings);
  return dir;
};

const applyDefaults = (dir) => {
  const result = execFileSync(process.execPath, [SCRIPT], {
    env: { ...process.env, SETTINGS_DIR: dir },
    encoding: 'utf8',
  }).trim();
  const settings = fs.existsSync(path.join(dir, 'settings.json'))
    ? fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')
    : null;
  return { result, settings };
};

test('a new VS Code space saves files automatically', () => {
  const { result, settings } = applyDefaults(settingsDir());
  assert.equal(result, 'added files.autoSave');
  assert.deepEqual(JSON.parse(settings), { 'files.autoSave': 'afterDelay' });
});

test('auto-save is added next to existing settings, keeping comments', () => {
  const dir = settingsDir('{\n  // my font\n  "editor.fontSize": 16,\n}\n');
  const { settings } = applyDefaults(dir);
  assert.match(settings, /\/\/ my font/);
  assert.match(settings, /"editor\.fontSize": 16/);
  assert.match(settings, /"files\.autoSave": "afterDelay"/);
});

test("someone's own auto-save choice is kept", () => {
  const { result, settings } = applyDefaults(settingsDir('{ "files.autoSave": "off" }'));
  assert.equal(result, 'kept own settings');
  assert.deepEqual(JSON.parse(settings), { 'files.autoSave': 'off' });
});

test('auto-save is only added once, so turning it off later sticks', () => {
  const dir = settingsDir();
  applyDefaults(dir);
  fs.writeFileSync(path.join(dir, 'settings.json'), '{}');
  const { result, settings } = applyDefaults(dir);
  assert.equal(result, 'nothing to add');
  assert.equal(settings, '{}');
});

test('settings that cannot be read are left untouched', () => {
  const original = '{ "editor.fontSize": 16 oops }';
  const { result, settings } = applyDefaults(settingsDir(original));
  assert.equal(result, 'settings unreadable');
  assert.equal(settings, original);
});
