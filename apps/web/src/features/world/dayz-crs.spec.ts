import { describe, expect, it } from 'vitest';

import {
  dayzDistanceMeters,
  dayzToLatLng,
  formatDayzDistance,
  latLngToDayz,
  metersToCrsRadius,
} from './dayz-crs';

describe('dayz-crs projection', () => {
  const WORLD = 15360;

  it('maps DayZ corners accurately to Leaflet CRS.Simple bounds', () => {
    // South-West (0, 0) -> bottom-left [-256, 0]
    expect(dayzToLatLng(0, 0, WORLD)).toEqual([-256, 0]);
    // North-West (0, 15360) -> top-left [0, 0]
    expect(dayzToLatLng(0, WORLD, WORLD)).toEqual([0, 0]);
    // North-East (15360, 15360) -> top-right [0, 256]
    expect(dayzToLatLng(WORLD, WORLD, WORLD)).toEqual([0, 256]);
    // South-East (15360, 0) -> bottom-right [-256, 256]
    expect(dayzToLatLng(WORLD, 0, WORLD)).toEqual([-256, 256]);
  });

  it('round-trips arbitrary DayZ coordinates without drift', () => {
    const [lat, lng] = dayzToLatLng(4500, 10200, WORLD);
    const back = latLngToDayz(lat, lng, WORLD);
    expect(back.x).toBeCloseTo(4500, 6);
    expect(back.z).toBeCloseTo(10200, 6);
  });

  it('computes meters radius and Euclidean distance', () => {
    expect(metersToCrsRadius(1536, WORLD, 256)).toBeCloseTo(25.6, 6);
    expect(dayzDistanceMeters({ x: 0, z: 0 }, { x: 300, z: 400 })).toBe(500);
    expect(formatDayzDistance(420)).toBe('420 m');
    expect(formatDayzDistance(2350)).toBe('2.35 km');
  });
});
