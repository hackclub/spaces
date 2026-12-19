export const REGIONS = {
  iad1: { label: 'US East', place: 'Washington, D.C.', failoverRegions: ['cle1'] },
  arn1: { label: 'Europe', place: 'Stockholm', failoverRegions: ['fra1'] },
  bom1: { label: 'India', place: 'Mumbai', failoverRegions: ['sin1'] },
};

export const DEFAULT_REGION = 'arn1';

export const REGION_IDS = Object.keys(REGIONS);

export const isRegion = (value) => typeof value === 'string' && Object.hasOwn(REGIONS, value);

const NEAR_EUROPE = new Set(['TR', 'IL', 'CY', 'GE', 'AM', 'AZ']);

/** @param {{ continent?: string, country?: string }} [place] */
export const regionForPlace = ({ continent, country } = {}) => {
  const code = String(continent || '').toUpperCase();
  if (code === 'NA' || code === 'SA') return 'iad1';
  if (code === 'AS') return NEAR_EUROPE.has(String(country || '').toUpperCase()) ? 'arn1' : 'bom1';
  if (code === 'OC') return 'bom1';
  return DEFAULT_REGION;
};

export const regionFromRequest = (req) =>
  regionForPlace({
    continent: req.get('x-vercel-ip-continent'),
    country: req.get('x-vercel-ip-country'),
  });

export const countryFromRequest = (req) => {
  const country = String(req.get('x-vercel-ip-country') || '').toUpperCase();
  return /^[A-Z]{2}$/.test(country) ? country : null;
};

export const regionList = () => REGION_IDS.map((id) => ({ id, label: REGIONS[id].label, place: REGIONS[id].place }));
