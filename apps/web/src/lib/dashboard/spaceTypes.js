import { logoFor } from '../spaceTypeIcons.js';

const GUI_TYPES = ['kicad', 'blender', 'freecad', 'godot', 'renpy', 'onshape', 'linux-desktop', 'intellij', 'slick'];
const WEB_TYPES = ['love2d'];

export function kindOf(spaceTypes, type) {
  const value = (type || '').toLowerCase();
  const known = spaceTypes.find((spaceType) => spaceType.value === value);
  return known?.kind ?? (GUI_TYPES.includes(value) ? 'gui' : WEB_TYPES.includes(value) ? 'web' : 'editor');
}

export const isGuiType = (spaceTypes, type) => kindOf(spaceTypes, type) === 'gui';

export const isReadyType = (spaceTypes, type, region = null) => {
  const known = spaceTypes.find((spaceType) => spaceType.value === (type || '').toLowerCase());
  if (region && Array.isArray(known?.readyRegions)) return known.readyRegions.includes(region);
  return Boolean(known?.ready);
};

export const regionName = (regions, id) => regions.find((region) => region.id === id)?.label ?? id;

export const typeLabel = (spaceTypes, type) =>
  logoFor(type)?.label || spaceTypes.find((t) => t.value === type)?.label || type;

export function startSeconds(spaceTypes, type) {
  const kind = kindOf(spaceTypes, type);
  return kind === 'gui' ? 30 : kind === 'web' ? 8 : 15;
}

export function createSeconds(spaceTypes, type, region = null) {
  const kind = kindOf(spaceTypes, type);
  if (kind === 'web') return 8;
  if (kind === 'editor') return 20;
  return isReadyType(spaceTypes, type, region) ? 15 : 75;
}

export const isChanging = (space) => !space.locked && ['starting', 'stopping', 'deleting'].includes(space.status);

export const spaceLabel = (space) => space.name || space.type;
