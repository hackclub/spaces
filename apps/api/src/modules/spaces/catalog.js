import codeServer from './types/code-server.js';
import blender from './types/blender.js';
import kicad from './types/kicad.js';
import godot from './types/godot.js';
import freecad from './types/freecad.js';
import love2d from './types/love2d.js';
import renpy from './types/renpy.js';
import onshape from './types/onshape.js';
import linuxDesktop from './types/linux-desktop.js';
import intellij from './types/intellij.js';
import slick from './types/slick.js';

export const spaceConfigs = {
  'code-server': codeServer,
  blender,
  kicad,
  godot,
  freecad,
  love2d,
  renpy,
  onshape,
  'linux-desktop': linuxDesktop,
  intellij,
  slick,
};

export const configFor = (type) => {
  const key = typeof type === 'string' ? type.toLowerCase() : '';
  return Object.hasOwn(spaceConfigs, key) ? spaceConfigs[key] : undefined;
};

export const githubTarget = (config) => {
  if (config?.kind === 'editor') return { desktop: false };
  if (config?.kind === 'gui' && config.github) return { desktop: true };
  return null;
};

export const hasBetaAccess = (user) => Boolean(user?.beta_access || user?.is_superadmin);

export const isBeta = (type, betas = new Map()) =>
  betas.has(type) ? Boolean(betas.get(type)) : Boolean(spaceConfigs[type]?.beta);

export const availableSpaceTypes = (
  user,
  { readyRegions = new Map(), versions = new Map(), region = null, betas = new Map() } = {},
) =>
  Object.entries(spaceConfigs)
    .filter(([value]) => !isBeta(value, betas) || hasBetaAccess(user))
    .map(([value, config]) => ({
      value,
      label: config.title,
      description: config.summary,
      details: config.about ?? config.description,
      kind: config.kind,
      category: config.category ?? 'Other',
      beta: isBeta(value, betas),
      tracksHackatime: config.kind === 'editor' || Boolean(config.hackatime),
      github: Boolean(githubTarget(config)),
      repo: config.kind === 'editor' || Boolean(config.repo),
      ready: (readyRegions.get(value) ?? []).includes(region),
      readyRegions: readyRegions.get(value) ?? [],
      version: config.versionLabel ?? config.versions?.find((row) => !row.base)?.current ?? versions.get(value) ?? null,
    }));
