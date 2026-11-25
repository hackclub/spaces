import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parse } from 'yaml';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';

const addFormats = /** @type {any} */ (addFormatsModule).default ?? addFormatsModule;

const SPEC_ID = 'openapi';
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

export const spec = parse(fs.readFileSync(new URL('../../../../docs/api/openapi.yaml', import.meta.url), 'utf8'));

const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
ajv.addSchema({ ...spec, $id: SPEC_ID });

const pointer = (...parts) => parts.map((part) => String(part).replace(/~/g, '~0').replace(/\//g, '~1')).join('/');

const templates = Object.keys(spec.paths)
  .map((template) => ({
    template,
    params: (template.match(/\{[^}]+\}/g) ?? []).length,
    pattern: new RegExp(`^${template.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\?\{[^}]+\\?\}/g, '[^/]+')}$`),
  }))
  .sort((a, b) => a.params - b.params);

export const matchOperation = (method, path) => {
  const bare = path.split('?')[0];
  const found = templates.find(({ pattern }) => pattern.test(bare));
  const verb = method.toLowerCase();
  if (!found || !METHODS.includes(verb) || !spec.paths[found.template][verb]) return null;
  return { template: found.template, method: verb, operation: spec.paths[found.template][verb] };
};

const validators = new Map();

const validatorFor = (template, method, status, contentType) => {
  const key = `${method} ${template} ${status} ${contentType}`;
  if (!validators.has(key)) {
    const schema = spec.paths[template][method].responses?.[status]?.content?.[contentType]?.schema;
    validators.set(
      key,
      schema
        ? ajv.compile({
            $ref: `${SPEC_ID}#/${pointer('paths', template, method, 'responses', status, 'content', contentType, 'schema')}`,
          })
        : null,
    );
  }
  return validators.get(key);
};

export const checked = new Set();
export const undescribed = new Set();

export const checkResponse = ({ method, path, status, contentType, body }) => {
  if (status < 200 || status >= 300 || !contentType?.includes('application/json')) return;
  const match = matchOperation(method, path);
  assert.ok(match, `${method} ${path} answered ${status} but isn't in docs/api/openapi.yaml`);
  const responses = match.operation.responses ?? {};
  assert.ok(
    responses[status],
    `${method.toUpperCase()} ${match.template} answered ${status}, which docs/api/openapi.yaml doesn't list`,
  );
  const validate = validatorFor(match.template, match.method, String(status), 'application/json');
  const label = `${match.method.toUpperCase()} ${match.template} ${status}`;
  if (!validate) {
    undescribed.add(label);
    return;
  }
  checked.add(label);
  if (!validate(body)) {
    const problems = (validate.errors ?? [])
      .slice(0, 8)
      .map((error) => `  ${error.instancePath || '(body)'} ${error.message}`)
      .join('\n');
    assert.fail(
      `${label} doesn't match docs/api/openapi.yaml:\n${problems}\nBody: ${JSON.stringify(body).slice(0, 600)}`,
    );
  }
};
