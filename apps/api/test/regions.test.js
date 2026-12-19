import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  DEFAULT_REGION,
  OFFERED_REGION_IDS,
  REGIONS,
  distanceKm,
  isOfferedRegion,
  isRegion,
  regionForPlace,
} from '../src/modules/spaces/regions.js';

describe('space regions', () => {
  test('North America is split between US East and US West by distance', () => {
    assert.equal(regionForPlace({ continent: 'NA', country: 'US', latitude: '40.71', longitude: '-74.01' }), 'iad1');
    assert.equal(regionForPlace({ continent: 'NA', country: 'US', latitude: '41.88', longitude: '-87.63' }), 'iad1');
    assert.equal(regionForPlace({ continent: 'NA', country: 'US', latitude: '34.05', longitude: '-118.24' }), 'sfo1');
    assert.equal(regionForPlace({ continent: 'NA', country: 'CA', latitude: '49.28', longitude: '-123.12' }), 'sfo1');
    assert.equal(regionForPlace({ continent: 'NA', country: 'US' }), 'iad1');
  });

  test('South America gets US East', () => {
    assert.equal(regionForPlace({ continent: 'SA', country: 'BR', latitude: '-23.55', longitude: '-46.63' }), 'iad1');
  });

  test('Europe, Africa and the countries next to Europe get Frankfurt', () => {
    assert.equal(regionForPlace({ continent: 'EU', country: 'GB', latitude: '51.51', longitude: '-0.13' }), 'fra1');
    assert.equal(regionForPlace({ continent: 'EU', country: 'SE', latitude: '59.33', longitude: '18.07' }), 'fra1');
    assert.equal(regionForPlace({ continent: 'AF', country: 'ZA', latitude: '-26.2', longitude: '28.05' }), 'fra1');
    assert.equal(regionForPlace({ continent: 'AS', country: 'TR' }), 'fra1');
  });

  test('the rest of Asia gets Mumbai and Oceania gets Sydney', () => {
    assert.equal(regionForPlace({ continent: 'AS', country: 'IN' }), 'bom1');
    assert.equal(regionForPlace({ continent: 'AS', country: 'JP' }), 'bom1');
    assert.equal(regionForPlace({ continent: 'OC', country: 'AU', latitude: '-37.81', longitude: '144.96' }), 'syd1');
    assert.equal(regionForPlace({ continent: 'OC', country: 'NZ' }), 'syd1');
  });

  test('without a continent the nearest offered region wins, and with nothing the default', () => {
    assert.equal(regionForPlace({ latitude: '-33.9', longitude: '151.2' }), 'syd1');
    assert.equal(regionForPlace({ latitude: 'north', longitude: '9' }), DEFAULT_REGION);
    assert.equal(regionForPlace({}), DEFAULT_REGION);
    assert.equal(regionForPlace({ continent: 'AN' }), DEFAULT_REGION);
  });

  test('Stockholm still runs its spaces but takes no new ones', () => {
    assert.equal(isRegion('arn1'), true);
    assert.equal(isOfferedRegion('arn1'), false);
    assert.deepEqual(OFFERED_REGION_IDS, ['iad1', 'sfo1', 'fra1', 'bom1', 'syd1']);
    assert.ok(isOfferedRegion(DEFAULT_REGION));
    assert.equal(isRegion('constructor'), false);
    for (const region of Object.values(REGIONS)) assert.ok(region.failoverRegions.length > 0);
  });

  test('distances are great-circle kilometres', () => {
    assert.ok(Math.abs(distanceKm(REGIONS.iad1.at, REGIONS.sfo1.at) - 3900) < 100);
  });
});
