import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { themes } from '../../web/src/themes.js';
import { EDITOR_THEMES } from '../src/modules/users/editor-themes.js';

const SCRIPT = fileURLToPath(new URL('../../space-runtime/images/code-server/apply-theme.cjs', import.meta.url));

const settingsDir = (settings, marker) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spaces-theme-'));
  if (settings !== undefined) fs.writeFileSync(path.join(dir, 'settings.json'), settings);
  if (marker !== undefined) fs.writeFileSync(path.join(dir, '.spaces-theme'), marker);
  return dir;
};

const applyTheme = (dir, themeName) => {
  const result = execFileSync(process.execPath, [SCRIPT], {
    env: { ...process.env, SETTINGS_DIR: dir, THEME_NAME: themeName },
    encoding: 'utf8',
  }).trim();
  const read = (name) => {
    try {
      return fs.readFileSync(path.join(dir, name), 'utf8');
    } catch {
      return null;
    }
  };
  return { result, settings: read('settings.json'), marker: read('.spaces-theme') };
};

test('every website theme has a VS Code theme, and nothing else does', () => {
  assert.deepEqual(Object.keys(EDITOR_THEMES).sort(), Object.keys(themes).sort());
});

test('a space with no settings gets the theme', () => {
  const { result, settings, marker } = applyTheme(settingsDir(), 'Nord');
  assert.equal(result, 'applied');
  assert.deepEqual(JSON.parse(settings), { 'workbench.colorTheme': 'Nord' });
  assert.equal(marker, 'Nord');
});

test('other settings and comments are kept when the theme is added', () => {
  const original = '{\n  // my font\n  "editor.fontSize": 16, /* big */\n  "files.autoSave": "afterDelay",\n}\n';
  const { result, settings } = applyTheme(settingsDir(original), 'Default Dark Modern');
  assert.equal(result, 'applied');
  assert.match(settings, /\/\/ my font/);
  assert.match(settings, /\/\* big \*\//);
  assert.match(settings, /"editor\.fontSize": 16/);
  assert.match(settings, /"workbench\.colorTheme": "Default Dark Modern"/);
});

test('a theme Spaces set earlier is switched', () => {
  const dir = settingsDir('{ "workbench.colorTheme": "Nord", "editor.tabSize": 2 }', 'Nord');
  const { result, settings, marker } = applyTheme(dir, 'Catppuccin Mocha');
  assert.equal(result, 'applied');
  assert.deepEqual(JSON.parse(settings), { 'workbench.colorTheme': 'Catppuccin Mocha', 'editor.tabSize': 2 });
  assert.equal(marker, 'Catppuccin Mocha');
});

test('a theme picked inside VS Code is left alone', () => {
  const original = '{ "workbench.colorTheme": "Monokai" }';
  const { result, settings } = applyTheme(settingsDir(original, 'Nord'), 'Default Light Modern');
  assert.equal(result, 'kept own theme');
  assert.equal(settings, original);
});

test('a theme picked before Spaces ever set one is left alone', () => {
  const original = '{ "workbench.colorTheme": "Solarized Dark" }';
  const { result, settings } = applyTheme(settingsDir(original), 'Nord');
  assert.equal(result, 'kept own theme');
  assert.equal(settings, original);
});

test('settings that are not valid JSON are not touched', () => {
  const original = '{ "editor.fontSize": 16 oops }';
  const { result, settings } = applyTheme(settingsDir(original), 'Nord');
  assert.equal(result, 'settings unreadable');
  assert.equal(settings, original);
});

test('an empty settings object gets the theme without a trailing comma', () => {
  const { settings } = applyTheme(settingsDir('{}'), 'Nord');
  assert.deepEqual(JSON.parse(settings), { 'workbench.colorTheme': 'Nord' });
});
