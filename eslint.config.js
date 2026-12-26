import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import n from 'eslint-plugin-n';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';

const nodeFiles = [
  '*.js',
  'apps/api/**/*.js',
  'apps/web/scripts/**/*.mjs',
  'apps/web/vite.config.js',
  'apps/web/playwright.config.js',
  'apps/space-runtime/desktop/**/*.mjs',
  'apps/space-runtime/love/server.mjs',
  'apps/space-runtime/shared/**/*.mjs',
];

const browserFiles = [
  'apps/web/src/**/*.{js,svelte}',
  'apps/web/public/*.js',
  'apps/space-runtime/love/*.js',
  'apps/space-runtime/desktop/*.js',
  'apps/space-runtime/shared/*.js',
];

export default [
  { ignores: ['**/dist/', 'apps/web/public/love/', 'apps/space-runtime/images/'] },
  js.configs.recommended,
  ...svelte.configs.recommended,
  {
    files: nodeFiles,
    ...n.configs['flat/recommended-module'],
    languageOptions: { ...n.configs['flat/recommended-module'].languageOptions, globals: globals.node },
  },
  {
    files: browserFiles,
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['apps/web/test/**/*.js', 'apps/web/e2e/**/*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ['apps/web/public/theme-init.js'],
    languageOptions: { sourceType: 'script' },
  },
  {
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-unused-vars': ['error', { ignoreRestSiblings: true }],
      // {@html} only renders SVG files bundled with ?raw.
      'svelte/no-at-html-tags': 'off',
      // Keyed each blocks change how lists update, so keys are added one list at a time.
      'svelte/require-each-key': 'off',
      // Sets and Maps in state are replaced on every change, and local ones aren't state.
      'svelte/prefer-svelte-reactivity': 'off',
    },
  },
  {
    files: ['apps/api/test/**'],
    rules: {
      // The tests fake modules with node:test, which Node 24 still marks experimental.
      'n/no-unsupported-features/node-builtins': ['error', { ignores: ['test.mock.module'] }],
    },
  },
  {
    files: ['**/scripts/**'],
    rules: {
      // Command-line scripts exit with a status code.
      'n/no-process-exit': 'off',
    },
  },
  prettier,
  ...svelte.configs.prettier,
];
