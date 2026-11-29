import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { availableSpaceTypes } from '../src/modules/spaces/catalog.js';

describe('space types', () => {
  test('VS Code and Godot can start from a GitHub repo, other types cannot', () => {
    const types = Object.fromEntries(availableSpaceTypes({ is_superadmin: true }).map((type) => [type.value, type]));
    assert.equal(types['code-server'].repo, true);
    assert.equal(types.godot.repo, true);
    assert.equal(types.blender.repo, false);
    assert.equal(types.love2d.repo, false);
  });
});
