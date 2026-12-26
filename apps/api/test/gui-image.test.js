import assert from 'node:assert/strict';
import { test } from 'node:test';
import { finished } from './support/commands.js';
import { imageRepo, pickGuiImage } from '../src/integrations/vercel-sandbox.js';

const answering = (...outputs) => {
  const calls = [];
  return {
    calls,
    runCommand: async (params) => {
      calls.push(params);
      const output = outputs[Math.min(calls.length - 1, outputs.length - 1)];
      return finished({ stdout: output });
    },
  };
};

const build = { tag: 'spaces-godot:4.8-1', dockerfile: 'FROM scratch' };

test('the image repository drops the tag and digest but keeps the registry', () => {
  assert.equal(imageRepo('spaces-godot:4.8-1'), 'spaces-godot');
  assert.equal(imageRepo('linuxserver/freecad:1.1.4-ls160@sha256:443e'), 'linuxserver/freecad');
  assert.equal(imageRepo('localhost:5000/team/app:2'), 'localhost:5000/team/app');
  assert.equal(imageRepo('ghcr.io/linuxserver/baseimage-selkies@sha256:79ab'), 'ghcr.io/linuxserver/baseimage-selkies');
});

test('a space that already has the current image runs it without building', async () => {
  const sandbox = answering('current spaces-godot:4.8-1\n');
  assert.deepEqual(await pickGuiImage(sandbox, { image: 'base', build }), {
    state: 'current',
    runImage: 'spaces-godot:4.8-1',
  });
  assert.equal(sandbox.calls.length, 1);
  assert.equal(sandbox.calls[0].env.TARGET, 'spaces-godot:4.8-1');
  assert.equal(sandbox.calls[0].env.REPO, 'spaces-godot');
  assert.doesNotMatch(sandbox.calls[0].args.at(-1), /docker (build|pull)/);
});

test('a space with an older image runs that one instead of building at start', async () => {
  const sandbox = answering('outdated 3f2a1b\n');
  assert.deepEqual(await pickGuiImage(sandbox, { image: 'base', build }), { state: 'outdated', runImage: '3f2a1b' });
  assert.equal(sandbox.calls.length, 1);
});

test('only a space with no image of its app at all sets it up at start', async () => {
  const sandbox = answering('missing\n', '');
  assert.deepEqual(await pickGuiImage(sandbox, { image: 'base', build }), {
    state: 'missing',
    runImage: 'spaces-godot:4.8-1',
  });
  assert.equal(sandbox.calls.length, 2);
  assert.match(sandbox.calls[1].args.at(-1), /docker build/);
});
