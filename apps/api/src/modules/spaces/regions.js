export const REGIONS = {
  iad1: { label: 'US East', place: 'Washington, D.C.', failoverRegions: ['cle1'], at: [38.9, -77.04], offered: true },
  sfo1: { label: 'US West', place: 'San Francisco', failoverRegions: ['pdx1'], at: [37.77, -122.42], offered: true },
  fra1: { label: 'Europe', place: 'Frankfurt', failoverRegions: ['cdg1'], at: [50.11, 8.68], offered: true },
  arn1: { label: 'Europe', place: 'Stockholm', failoverRegions: ['fra1'], at: [59.33, 18.07], offered: false },
  bom1: { label: 'India', place: 'Mumbai', failoverRegions: ['sin1'], at: [19.08, 72.88], offered: true },
  syd1: { label: 'Oceania', place: 'Sydney', failoverRegions: ['sin1'], at: [-33.87, 151.21], offered: true },
};

export const DEFAULT_REGION = 'fra1';

export const REGION_IDS = Object.keys(REGIONS);

export const OFFERED_REGION_IDS = REGION_IDS.filter((id) => REGIONS[id].offered);

export const isRegion = (value) => typeof value === 'string' && Object.hasOwn(REGIONS, value);

export const isOfferedRegion = (value) => isRegion(value) && REGIONS[value].offered;

const NEAR_EUROPE = new Set(['TR', 'IL', 'CY', 'GE', 'AM', 'AZ']);

const CANDIDATES = {
  NA: ['iad1', 'sfo1'],
  SA: ['iad1'],
  EU: ['fra1'],
  AF: ['fra1'],
  OC: ['syd1'],
};

const candidatesFor = (continent, country) => {
  if (continent === 'AS') return NEAR_EUROPE.has(country) ? ['fra1'] : ['bom1'];
  return CANDIDATES[continent] ?? null;
};

const toRadians = (degrees) => (degrees * Math.PI) / 180;

/**
 * @param {number[]} from
 * @param {number[]} to
 */
export const distanceKm = ([lat1, lon1], [lat2, lon2]) => {
  const a =
    Math.sin(toRadians(lat2 - lat1) / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(toRadians(lon2 - lon1) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
};

const coordinates = (latitude, longitude) => {
  const lat = Number.parseFloat(String(latitude ?? ''));
  const lon = Number.parseFloat(String(longitude ?? ''));
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
    ? [lat, lon]
    : null;
};

const nearest = (ids, point) =>
  ids.reduce((best, id) => (distanceKm(point, REGIONS[id].at) < distanceKm(point, REGIONS[best].at) ? id : best));

/** @param {{ continent?: string, country?: string, latitude?: string | number, longitude?: string | number }} [place] */
export const regionForPlace = ({ continent, country, latitude, longitude } = {}) => {
  const candidates = candidatesFor(String(continent || '').toUpperCase(), String(country || '').toUpperCase());
  const point = coordinates(latitude, longitude);
  if (candidates) return point ? nearest(candidates, point) : candidates[0];
  return point ? nearest(OFFERED_REGION_IDS, point) : DEFAULT_REGION;
};

export const regionFromRequest = (req) =>
  regionForPlace({
    continent: req.get('x-vercel-ip-continent'),
    country: req.get('x-vercel-ip-country'),
    latitude: req.get('x-vercel-ip-latitude'),
    longitude: req.get('x-vercel-ip-longitude'),
  });

export const countryFromRequest = (req) => {
  const country = String(req.get('x-vercel-ip-country') || '').toUpperCase();
  return /^[A-Z]{2}$/.test(country) ? country : null;
};

export const regionList = () =>
  REGION_IDS.map((id) => ({ id, label: REGIONS[id].label, place: REGIONS[id].place, offered: REGIONS[id].offered }));
