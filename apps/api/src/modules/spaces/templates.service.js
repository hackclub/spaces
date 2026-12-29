import pg from '../../lib/db.js';
import { buildTemplateSnapshot, deleteSnapshot } from '../../integrations/vercel-sandbox.js';
import { TEMPLATE_CALL_LIMIT_MS } from '../../lib/run-limits.js';
import { logger } from '../../lib/logger.js';
import { logAdminAction } from '../admin/admin-log.repo.js';
import { config as appConfig } from '../../lib/config.js';
import { DEFAULT_REGION, OFFERED_REGION_IDS } from './regions.js';
import { betaOverrides, prebuiltImageTypes } from './type-settings.repo.js';

const TEMPLATE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const TABLE = 'space_type_templates';

export const templateSource = (config) => config.build?.tag ?? config.image;

const isCurrent = (template, config) => Boolean(template) && template.source === templateSource(config);

const isFresh = (template, config) =>
  isCurrent(template, config) && Date.now() - new Date(template.built_at).getTime() < TEMPLATE_MAX_AGE_MS;

export const hasTemplates = (config) => config?.kind === 'gui' && !config.imageOnly;

const guiTypes = (configs) => Object.entries(configs).filter(([, config]) => hasTemplates(config));

const keyOf = (type, region) => `${type}@${region}`;

const templatesByKey = async () =>
  new Map((await pg(TABLE)).map((template) => [keyOf(template.type, template.region), template]));

export const findTemplate = async (type, config, region) => {
  const template = await pg(TABLE).where({ type, region }).first();
  return isCurrent(template, config) ? template : null;
};

export const readyTemplateRegions = async (configs) => {
  const ready = new Map(
    Object.entries(configs)
      .filter(([, config]) => config.imageOnly)
      .map(([type]) => [type, [...OFFERED_REGION_IDS]]),
  );
  for (const template of await pg(TABLE)) {
    const config = configs[template.type];
    if (!hasTemplates(config) || !isCurrent(template, config)) continue;
    ready.set(template.type, [...(ready.get(template.type) ?? []), template.region]);
  }
  return ready;
};

export const appVersion = (version) => (version ? String(version).replace(/-ls\d+$/, '') : null);

const newestCurrent = (templates, type, config) =>
  [DEFAULT_REGION, ...OFFERED_REGION_IDS.filter((region) => region !== DEFAULT_REGION)]
    .map((region) => templates.get(keyOf(type, region)))
    .find((template) => isCurrent(template, config) && template.version);

export const templateVersions = async (configs) => {
  const templates = await templatesByKey();
  const versions = new Map();
  for (const [type, config] of Object.entries(configs)) {
    const template = newestCurrent(templates, type, config);
    if (template) versions.set(type, appVersion(template.version));
  }
  return versions;
};

const describeTemplate = (template, config, region) => ({
  region,
  current: isCurrent(template, config),
  builtAt: template?.built_at ?? null,
  sizeBytes: template?.size_bytes ? Number(template.size_bytes) : null,
  version: template?.version ?? null,
});

export const listTemplates = async (configs) => {
  const templates = await templatesByKey();

  return guiTypes(configs).flatMap(([type, config]) =>
    OFFERED_REGION_IDS.map((region) => {
      const template = templates.get(keyOf(type, region));
      return {
        type,
        region,
        label: config.title,
        source: templateSource(config),
        current: isCurrent(template, config),
        builtAt: template?.built_at ?? null,
        sizeBytes: template?.size_bytes ? Number(template.size_bytes) : null,
      };
    }),
  );
};

export const listSpaceTypes = async (configs) => {
  const [templates, betas, imageTypes] = await Promise.all([templatesByKey(), betaOverrides(), prebuiltImageTypes()]);

  return Object.entries(configs).map(([type, config]) => {
    const gui = hasTemplates(config);
    const regional = gui
      ? OFFERED_REGION_IDS.map((region) => describeTemplate(templates.get(keyOf(type, region)), config, region))
      : [];
    const versionSource = gui ? newestCurrent(templates, type, config) : null;
    const builtTimes = regional.map((template) => template.builtAt).filter(Boolean);
    return {
      type,
      title: config.title,
      category: config.category ?? 'Other',
      kind: config.kind,
      beta: betas.has(type) ? Boolean(betas.get(type)) : Boolean(config.beta),
      prebuiltImage: config.prebuiltImage
        ? {
            image: config.prebuiltImage,
            enabled: Boolean(config.imageOnly) || imageTypes.has(type),
            required: Boolean(config.imageOnly),
          }
        : null,
      source: gui ? templateSource(config) : null,
      versions: (config.versions ?? []).map((version) => ({
        name: version.name,
        current: version.current ?? (version.fromTemplate && versionSource ? versionSource.version : null),
        note: version.note ?? null,
        fromTemplate: Boolean(version.fromTemplate),
        latestUrl: version.latestUrl,
      })),
      template: gui
        ? {
            current: regional.every((template) => template.current),
            builtAt: builtTimes.length
              ? builtTimes.reduce((oldest, time) => (new Date(time) < new Date(oldest) ? time : oldest))
              : null,
            sizeBytes: regional.reduce((total, template) => total + (template.sizeBytes ?? 0), 0) || null,
            version: versionSource?.version ?? null,
          }
        : null,
      templates: regional,
    };
  });
};

export const buildTemplate = async (type, config, region) => {
  const source = templateSource(config);
  const { snapshotId, sizeBytes, version } = await buildTemplateSnapshot(type, config, region);
  const previous = await pg(TABLE).where({ type, region }).first();

  await pg(TABLE)
    .insert({
      type,
      region,
      source,
      snapshot_id: snapshotId,
      size_bytes: sizeBytes,
      version: version ?? null,
      built_at: new Date(),
    })
    .onConflict(['type', 'region'])
    .merge();

  if (previous && previous.snapshot_id !== snapshotId) {
    await deleteSnapshot(previous.snapshot_id).catch((err) => {
      logger.error(`Failed to delete the old ${type} template in ${region} ${previous.snapshot_id}`, { err });
    });
  }

  return { type, region, source, snapshotId, sizeBytes };
};

const removeUnusedTemplates = async (configs, templates) => {
  const unused = templates.filter(
    (item) => !hasTemplates(configs[item.type]) || !OFFERED_REGION_IDS.includes(item.region),
  );
  for (const template of unused) {
    try {
      await deleteSnapshot(template.snapshot_id);
      await pg(TABLE).where({ type: template.type, region: template.region }).delete();
    } catch (err) {
      logger.error(`Failed to remove the unused ${template.type} template in ${template.region}`, { err });
    }
  }
};

const ownOrigin = () =>
  process.env.VERCEL_ENV === 'production' && process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : null;

/**
 * @param {string} type
 * @param {string} region
 * @param {{ origin: string, secret: string, fetchImpl?: (url: URL, init: RequestInit) => Promise<{ ok: boolean, status: number, json: () => Promise<any> }> }} options
 */
export const buildInOwnCall = async (type, region, { origin, secret, fetchImpl = fetch }) => {
  const url = new URL('/api/v1/cron/templates/build', origin);
  url.searchParams.set('type', type);
  url.searchParams.set('region', region);
  const response = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${secret}` },
    signal: AbortSignal.timeout(TEMPLATE_CALL_LIMIT_MS),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.success) {
    throw new Error(body?.error || body?.message || `The build call answered ${response.status}`);
  }
  return body.data;
};

/**
 * @param {string | null} type
 * @param {number} userId
 * @param {{ origin: string, secret: string, fetchImpl?: (url: URL, init: RequestInit) => Promise<{ ok: boolean, status: number }> }} options
 */
export const rebuildInOwnCall = async (type, userId, { origin, secret, fetchImpl = fetch }) => {
  const url = new URL('/api/v1/cron/templates/rebuild', origin);
  if (type) url.searchParams.set('type', type);
  url.searchParams.set('user', String(userId));
  const response = await fetchImpl(url, { headers: { Authorization: `Bearer ${secret}` } });
  if (!response.ok) throw new Error(`The rebuild call answered ${response.status}`);
};

const defaultBuilder = (configs) => {
  const origin = ownOrigin();
  const secret = appConfig.cronSecret;
  if (origin && secret) return (type, region) => buildInOwnCall(type, region, { origin, secret });
  return (type, region) => buildTemplate(type, configs[type], region);
};

export const rebuildTemplates = async (
  configs,
  { force = false, only = null, build = defaultBuilder(configs) } = {},
) => {
  const templates = await pg(TABLE);
  if (!only) await removeUnusedTemplates(configs, templates);
  const byKey = new Map(templates.map((template) => [keyOf(template.type, template.region), template]));
  const due = guiTypes(configs)
    .filter(([type]) => !only || type === only)
    .flatMap(([type, config]) => OFFERED_REGION_IDS.map((region) => [type, config, region]))
    .filter(([type, config, region]) => force || !isFresh(byKey.get(keyOf(type, region)), config));

  const results = await Promise.allSettled(due.map(([type, , region]) => build(type, region)));

  return due.map(([type, , region], index) =>
    results[index].status === 'fulfilled'
      ? { ok: true, ...results[index].value }
      : { ok: false, type, region, error: results[index].reason?.message || 'Failed to build the template' },
  );
};

export const rebuildAndLog = async (configs, { only = null, user }) => {
  const results = await rebuildTemplates(configs, { force: true, only });
  await logAdminAction(user, 'rebuild_templates', {
    details: {
      templates: results.map(({ type, region, ok, error }) =>
        ok ? { type, region, ok } : { type, region, ok, error },
      ),
    },
  });
  return results;
};

export const startRebuild = async (configs, { only = null, user }) => {
  const origin = ownOrigin();
  const secret = appConfig.cronSecret;
  if (origin && secret) return rebuildInOwnCall(only, user.id, { origin, secret });
  rebuildAndLog(configs, { only, user }).catch((err) => logger.error('Failed to rebuild the templates', { err }));
};
