import assert from 'node:assert/strict';
import fs from 'node:fs';
import { before, test } from 'node:test';
import { parse } from 'yaml';
import { useTestEnvironment } from './support/environment.js';

useTestEnvironment();

const { listRoutes, toOpenApiPath } = await import('./support/routes.js');
const { PERMISSION_KEYS } = await import('../src/modules/roles/permissions.service.js');

const API_PREFIX = '/api/v1';
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];
const spec = parse(fs.readFileSync(new URL('../../../docs/api/openapi.yaml', import.meta.url), 'utf8'));

const documented = Object.entries(spec.paths).flatMap(([path, item]) =>
  METHODS.filter((method) => item[method]).map((method) => ({ method, path, operation: item[method] })),
);

let served;

before(async () => {
  served = (await listRoutes()).map(({ method, path }) => `${method.toUpperCase()} ${toOpenApiPath(path)}`);
});

test('the API reference lists every route the API serves, and nothing else', () => {
  const listed = documented.map(({ method, path }) => `${method.toUpperCase()} ${API_PREFIX}${path}`);
  assert.deepEqual(
    served.filter((route) => !listed.includes(route)),
    [],
    'served but missing from docs/api/openapi.yaml',
  );
  assert.deepEqual(
    listed.filter((route) => !served.includes(route)),
    [],
    'in docs/api/openapi.yaml but not served',
  );
});

test('every documented operation has a summary, a tag and its path parameters', () => {
  const resolve = (parameter) =>
    parameter.$ref ? spec.components.parameters[parameter.$ref.split('/').pop()] : parameter;

  for (const { method, path, operation } of documented) {
    const where = `${method.toUpperCase()} ${path}`;
    assert.ok(operation.summary, `${where} has no summary`);
    assert.ok(operation.tags?.length, `${where} has no tag`);
    const declared = (operation.parameters ?? [])
      .map(resolve)
      .filter((parameter) => parameter.in === 'path')
      .map((parameter) => parameter.name);
    const needed = [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => name);
    assert.deepEqual(declared.sort(), needed.sort(), `${where} path parameters`);
  }
});

test('every permission named in the API reference exists', () => {
  for (const { method, path, operation } of documented) {
    const permission = operation['x-permission'];
    if (permission === undefined) continue;
    for (const key of [permission].flat()) {
      assert.ok(
        PERMISSION_KEYS.has(key) || ['superadmin', 'role grants', 'any admin permission'].includes(key),
        `${method.toUpperCase()} ${path} names ${key}`,
      );
    }
  }
});
