import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spaceConfigs } from '../src/modules/spaces/catalog.js';

const desktopTypes = Object.entries(spaceConfigs).filter(([, config]) => config.desktopImage);

test('every desktop app type except the Linux desktop has an image, named after the type', () => {
  assert.deepEqual(desktopTypes.map(([type]) => type).sort(), [
    'blender',
    'freecad',
    'godot',
    'kicad',
    'onshape',
    'renpy',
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

test("Ren'Py turns off the second mouse input path that makes it count a quick click twice", () => {
  assert.equal(spaceConfigs.renpy.env.SDL_VIDEO_X11_XINPUT2, '0');
});
