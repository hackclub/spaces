import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { spaceConfigs } from '../src/modules/spaces/catalog.js';
import { hasTemplates } from '../src/modules/spaces/templates.service.js';

const desktopTypes = Object.entries(spaceConfigs).filter(([, config]) => config.desktopImage);

test('every desktop app type except the Linux desktop has an image, named after the type', () => {
  assert.deepEqual(desktopTypes.map(([type]) => type).sort(), [
    'blender',
    'freecad',
    'godot',
    'intellij',
    'kicad',
    'onshape',
    'renpy',
    'slick',
  ]);
  for (const [type, config] of desktopTypes) {
    assert.equal(config.kind, 'gui');
    assert.equal(config.desktopImage.repository, `${type}-desktop`);
    assert.equal(config.prebuiltImage, `${type}-desktop:${config.desktopImage.tag}`);
  }
  assert.equal(spaceConfigs['linux-desktop'].prebuiltImage, undefined);
});

test('each image adds Node, the tools the API scripts use and the sandbox sudo rule on top of its type', () => {
  for (const [type, config] of desktopTypes) {
    const { dockerfile } = config.desktopImage;
    const extras = dockerfile.trimEnd().split('\n').at(-1);
    assert.match(extras, /nodejs curl procps sudo/, type);
    assert.match(extras, /Defaults !env_reset/, type);
    if (config.build) {
      assert.ok(dockerfile.startsWith(config.build.dockerfile.trimEnd()), type);
      assert.equal(config.desktopImage.tag, config.build.tag.split(':').at(-1), type);
    }
  }
  assert.match(spaceConfigs.kicad.desktopImage.dockerfile, /apk add --no-cache nodejs/);
  assert.match(spaceConfigs.freecad.desktopImage.dockerfile, /^FROM linuxserver\/freecad:/);
});

test('FreeCAD runs the X11 desktop its lock-down was written for, and Wayland desktops reset their labwc files', () => {
  assert.equal(spaceConfigs.freecad.env.PIXELFLUX_WAYLAND, 'false');
  for (const type of ['kicad', 'blender']) {
    assert.ok(spaceConfigs[type].resetFiles.includes('.config/labwc/autostart'), type);
    assert.ok(spaceConfigs[type].resetFiles.includes('.config/openbox/autostart'), type);
  }
});

test('the Godot terminal pastes with Ctrl+V, with or without Shift', () => {
  const terminal = readFileSync(new URL('../../space-runtime/images/godot/terminal.sh', import.meta.url), 'utf8');
  assert.match(terminal, /Ctrl <Key>V: insert-selection\(CLIPBOARD\)/);
});

test("Ren'Py turns off the second mouse input path that makes it count a quick click twice", () => {
  assert.equal(spaceConfigs.renpy.env.SDL_VIDEO_X11_XINPUT2, '0');
});

test('IntelliJ only runs from its image, so it has no templates', () => {
  assert.equal(spaceConfigs.intellij.imageOnly, true);
  assert.equal(hasTemplates(spaceConfigs.intellij), false);
  assert.equal(hasTemplates(spaceConfigs.kicad), true);
  assert.equal(hasTemplates(spaceConfigs['code-server']), false);
});

test('Slick only runs from its image and only opens Slack and its sign-in pages', () => {
  assert.equal(spaceConfigs.slick.imageOnly, true);
  assert.equal(spaceConfigs.slick.browserLogin, true);
  const policies = JSON.parse(
    readFileSync(new URL('../../space-runtime/images/slick/policies.json', import.meta.url), 'utf8'),
  );
  assert.deepEqual(policies.URLBlocklist, ['*']);
  assert.ok(policies.URLAllowlist.includes('slack.com'));
  assert.equal(policies.ExtensionSettings['*'].installation_mode, 'blocked');
});

test('Slick asks for the microphone only while a call uses it and has no webcam', () => {
  assert.equal(spaceConfigs.slick.env.SELKIES_MICROPHONE_ON_START, 'demand');
  assert.equal(spaceConfigs.slick.env.NO_WEBCAM, 'true');
  assert.equal(spaceConfigs.slick.env.SELKIES_UI_SIDEBAR_SHOW_WEBCAM, 'false|locked');
});

test('IntelliJ checks every download against a SHA-256 kept in the repo', () => {
  const { dockerfile } = spaceConfigs.intellij.desktopImage;
  assert.doesNotMatch(dockerfile, /\{\{|\|\s*(ba)?sh\b/);
  const args = Object.fromEntries(
    [...dockerfile.matchAll(/^ARG (\w+)=(.*)$/gm)].map(([, name, value]) => [name, value]),
  );
  const downloads = [...dockerfile.matchAll(/curl [^&]*?-o (\S+) /g)].map(([, file]) => file);
  assert.equal(downloads.length, 3);
  for (const file of downloads) {
    const check = [...dockerfile.matchAll(/echo "\$\{(\w+)\} {2}(\S+)" \| sha256sum -c -/g)].find(
      ([, , checked]) => checked === file,
    );
    assert.ok(check, file);
    assert.match(args[check[1]], /^[0-9a-f]{64}$/, file);
  }
});
