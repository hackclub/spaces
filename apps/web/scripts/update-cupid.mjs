import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REPO = 'mostlime12195/cupid';
const ARTIFACT = 'github-pages';
const WEB_DIR = path.resolve(import.meta.dirname, '..');
const LOVE_DIR = path.join(WEB_DIR, 'public', 'love');
const LOVE_TYPE_FILE = path.resolve(WEB_DIR, '..', 'api', 'src', 'modules', 'spaces', 'types', 'love2d.js');
const REQUIRED_FILES = ['index.html', 'export.html', 'love.wasm', 'love.mjs', 'fs-store.js', 'share.js'];

const runId = process.argv[2];
if (!/^\d+$/.test(runId ?? '')) {
  console.error('Usage: npm run cupid:update -w @hackclub/spaces-web -- <run-id>');
  console.error(
    `The run id is in the URL of a successful "Deploy to GitHub Pages" run on https://github.com/${REPO}/actions`,
  );
  process.exit(1);
}

const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' }).trim();

const commit = gh('run', 'view', runId, '--repo', REPO, '--json', 'headSha', '--jq', '.headSha');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cupid-'));
const site = path.join(work, 'site');

try {
  gh('run', 'download', runId, '--repo', REPO, '--name', ARTIFACT, '--dir', work);
  fs.mkdirSync(site);
  execFileSync('tar', ['-xf', path.join(work, 'artifact.tar'), '-C', site]);

  const missing = REQUIRED_FILES.filter((file) => !fs.existsSync(path.join(site, file)));
  if (missing.length) {
    throw new Error(
      `The build is missing ${missing.join(', ')}. Spaces serves or replaces these files, so check what changed upstream before updating.`,
    );
  }

  fs.rmSync(LOVE_DIR, { recursive: true, force: true });
  fs.cpSync(site, LOVE_DIR, { recursive: true });

  const wasmHash = crypto
    .createHash('sha256')
    .update(fs.readFileSync(path.join(LOVE_DIR, 'love.wasm')))
    .digest('hex');
  fs.writeFileSync(
    path.join(LOVE_DIR, 'CUPID_VERSION'),
    [
      `Cupid (https://github.com/${REPO}), the dist/ build output.`,
      `Source commit: ${commit}`,
      `Taken from the GitHub Pages artifact of workflow run ${runId}.`,
      `love.wasm SHA-256: ${wasmHash}`,
      'To update: npm run cupid:update -w @hackclub/spaces-web -- <run-id>',
      '',
    ].join('\n'),
  );

  const typeSource = fs.readFileSync(LOVE_TYPE_FILE, 'utf8');
  fs.writeFileSync(
    LOVE_TYPE_FILE,
    typeSource.replace(/const CUPID_COMMIT = "[0-9a-f]+";/, `const CUPID_COMMIT = "${commit}";`),
  );

  console.log(`Updated Cupid to ${commit.slice(0, 7)}.`);
  console.log(
    'Check the playground at /love/ and a LÖVE space before committing: the space overlays fs-store.js and share.js with apps/space-runtime/love.',
  );
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
