import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { DEFAULT_REGION, REGIONS, isRegion, regionForPlace } from '../src/modules/spaces/regions.js';

describe('space regions', () => {
  test('people in the Americas get US East', () => {
    assert.equal(regionForPlace({ continent: 'NA', country: 'US' }), 'iad1');
    assert.equal(regionForPlace({ continent: 'NA', country: 'CA' }), 'iad1');
    assert.equal(regionForPlace({ continent: 'SA', country: 'BR' }), 'iad1');
  });

  test('people in Europe and Africa get Stockholm', () => {
    assert.equal(regionForPlace({ continent: 'EU', country: 'GB' }), 'arn1');
    assert.equal(regionForPlace({ continent: 'AF', country: 'NG' }), 'arn1');
  });

  test('people in the rest of Asia and in Oceania get Mumbai, except countries next to Europe', () => {
    assert.equal(regionForPlace({ continent: 'AS', country: 'IN' }), 'bom1');
    assert.equal(regionForPlace({ continent: 'AS', country: 'NP' }), 'bom1');
    assert.equal(regionForPlace({ continent: 'AS', country: 'JP' }), 'bom1');
    assert.equal(regionForPlace({ continent: 'OC', country: 'AU' }), 'bom1');
    assert.equal(regionForPlace({ continent: 'AS', country: 'TR' }), 'arn1');
  });

  test('an unknown location falls back to the default region', () => {
    assert.equal(regionForPlace({}), DEFAULT_REGION);
    assert.equal(regionForPlace({ continent: 'AN' }), DEFAULT_REGION);
  });

  test('only the three regions are accepted, and each has a backup region', () => {
    assert.deepEqual(Object.keys(REGIONS).sort(), ['arn1', 'bom1', 'iad1']);
    assert.equal(isRegion('iad1'), true);
    assert.equal(isRegion('sfo1'), false);
    assert.equal(isRegion('constructor'), false);
    for (const region of Object.values(REGIONS)) assert.ok(region.failoverRegions.length > 0);
  });
});
