import fs from 'fs';
import os from 'os';

export const ACTIVITY_PATH = '/__spaces/activity';
export const STATUS_PATH = '/__spaces/status';
export const IDLE_SCRIPT_PATH = '/__spaces/idle.js';
export const IDLE_SCRIPT_TAG = `<script src="${IDLE_SCRIPT_PATH}" defer></script>`;

const MINUTE = 60 * 1000;
const CPU_SAMPLE_EVERY_MS = 30 * 1000;
const BUSY_CORES = 1;

const IDLE_SCRIPT = fs.readFileSync(new URL('./idle-banner.js', import.meta.url), 'utf8');

const envMs = (name, fallback) => {
  const value = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

export const readCpuTimes = () => {
  try {
    const values = fs.readFileSync('/proc/stat', 'utf8').split('\n', 1)[0].trim().split(/\s+/).slice(1).map(Number);
    if (values.length < 4 || values.some((value) => !Number.isFinite(value))) return null;
    return { idle: values[3] + (values[4] || 0), total: values.reduce((sum, value) => sum + value, 0) };
  } catch {
    return null;
  }
};

export const createActivityTracker = ({
  file = process.env.SPACE_ACTIVITY_FILE || '/tmp/spaces-activity.json',
  idleLimitMs = envMs('SPACE_IDLE_LIMIT_MS', 30 * MINUTE),
  maxRunMs = envMs('SPACE_MAX_RUN_MS', 8 * 60 * MINUTE),
  cores = os.cpus().length || 1,
  cpuTimes = readCpuTimes,
  sampleEveryMs = CPU_SAMPLE_EVERY_MS,
  now = Date.now,
} = {}) => {
  const startedAt = now();
  let lastInput = startedAt;
  let lastBusy = 0;
  let previous = cpuTimes();

  const save = () => {
    const temporary = `${file}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(temporary, JSON.stringify({ startedAt, lastInput, lastBusy }));
      fs.renameSync(temporary, file);
    } catch {
      fs.rmSync(temporary, { force: true });
    }
  };

  const sampleCpu = () => {
    const current = cpuTimes();
    if (current && previous && current.total > previous.total) {
      const busyShare = 1 - (current.idle - previous.idle) / (current.total - previous.total);
      if (busyShare * cores >= BUSY_CORES) {
        lastBusy = now();
        save();
      }
    }
    previous = current;
  };

  const markInput = () => {
    lastInput = now();
    save();
  };

  const status = () => ({
    now: now(),
    idleLimitMs,
    maxRunMs,
    idleStopAt: Math.max(lastInput, lastBusy) + idleLimitMs,
    limitStopAt: startedAt + maxRunMs,
  });

  save();
  const timer = sampleEveryMs > 0 ? setInterval(sampleCpu, sampleEveryMs) : null;
  timer?.unref();

  return { markInput, sampleCpu, status, stop: () => timer && clearInterval(timer) };
};

export const handleActivityRequest = (tracker, req, res, url) => {
  if (url.pathname === ACTIVITY_PATH && req.method === 'POST') {
    req.resume();
    tracker.markInput();
    res.writeHead(204, { 'Cache-Control': 'no-store' });
    res.end();
    return true;
  }
  if (url.pathname === STATUS_PATH && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(tracker.status()));
    return true;
  }
  if (url.pathname === IDLE_SCRIPT_PATH && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(IDLE_SCRIPT);
    return true;
  }
  return false;
};
