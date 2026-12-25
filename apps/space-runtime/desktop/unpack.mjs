import { spawn } from 'child_process';
import fs from 'fs/promises';
import path from 'path';

const MAX_BYTES = 2 * 1024 ** 3;
const MAX_FILES = 50000;
const TIME_LIMIT_MS = 3 * 60 * 1000;
const OWNER_ID = 1000;

const runUnzip = (args) =>
  new Promise((resolve, reject) => {
    const asOwner = process.getuid?.() === 0 ? { uid: OWNER_ID, gid: OWNER_ID } : {};
    const child = spawn('unzip', args, {
      ...asOwner,
      env: { PATH: process.env.PATH, LC_ALL: 'C.UTF-8' },
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: TIME_LIMIT_MS,
      killSignal: 'SIGKILL',
    });
    let output = '';
    child.stdout.on('data', (chunk) => {
      output = (output + chunk).slice(-4096);
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, output }));
  });

export const uploadedZip = (req, url, home) => {
  if (!home || req.method !== 'POST' || !url.pathname.endsWith('/api/upload')) return null;
  if (req.headers['x-upload-id'] && req.headers['x-upload-final'] !== '1') return null;
  let name;
  try {
    name = decodeURIComponent(String(req.headers['x-upload-path'] || ''));
  } catch {
    return null;
  }
  if (!/[^/]\.zip$/i.test(name) || name.includes('\\') || name.includes('\0')) return null;
  const file = path.resolve(home, name);
  return file.startsWith(`${path.resolve(home)}${path.sep}`) ? file : null;
};

const exists = (target) =>
  fs.lstat(target).then(
    () => true,
    () => false,
  );

const freeFolder = async (wanted) => {
  let target = wanted;
  for (let number = 1; await exists(target); number += 1) target = `${wanted}-${number}`;
  return target;
};

export const unpackZip = async (file, { run = runUnzip } = {}) => {
  const totals = (await run(['-Zt', file])).output.match(/(\d+) files?, (\d+) bytes uncompressed/);
  if (!totals) throw new Error('not a zip that can be read');
  const [files, bytes] = totals.slice(1).map(Number);
  if (!files || files > MAX_FILES || bytes > MAX_BYTES) throw new Error(`too big: ${files} files, ${bytes} bytes`);

  const folder = path.dirname(file);
  const stage = path.join(folder, `.unpacking-${process.pid}-${Date.now()}`);
  try {
    const { code } = await run(['-qq', '-o', file, '-d', stage]);
    if (code !== 0 && code !== 1) throw new Error(`unzip stopped with code ${code}`);
    const target = await freeFolder(path.join(folder, path.basename(file).slice(0, -'.zip'.length)));
    await fs.rename(stage, target);
    return target;
  } catch (err) {
    await fs.rm(stage, { recursive: true, force: true });
    throw err;
  }
};
