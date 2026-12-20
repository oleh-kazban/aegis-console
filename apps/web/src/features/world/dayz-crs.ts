import type { LatLngBoundsExpression, LatLngTuple } from 'leaflet';

/**
 * Projects DayZ world coordinates `[X, Z]` (origin `(0, 0)` at South-West, meters)
 * to Leaflet `L.CRS.Simple` `[lat, lng]` where zoom-0 tile `(0, 0)` spans
 * `lat: [-tileSize, 0]`, `lng: [0, tileSize]`.
 */
export function dayzToLatLng(
  x: number,
  z: number,
  worldSizeMeters: number,
  tileSize = 256,
): LatLngTuple {
  const scale = tileSize / worldSizeMeters;
  const lng = x * scale;
  const lat = (z - worldSizeMeters) * scale;
  return [lat, lng];
}

/**
 * Inverse projection from Leaflet `L.CRS.Simple` `[lat, lng]` back to DayZ meters `[X, Z]`.
 */
export function latLngToDayz(
  lat: number,
  lng: number,
  worldSizeMeters: number,
  tileSize = 256,
): { x: number; z: number } {
  const scale = worldSizeMeters / tileSize;
  const x = lng * scale;
  const z = worldSizeMeters + lat * scale;
  return { x, z };
}

/**
 * Returns Leaflet bounds covering the exact `[0..worldSizeMeters] × [0..worldSizeMeters]` map.
 */
export function dayzMapBounds(tileSize = 256): LatLngBoundsExpression {
  return [
    [-tileSize, 0],
    [0, tileSize],
  ];
}

/**
 * Converts a radius in DayZ meters to Leaflet CRS.Simple units.
 */
export function metersToCrsRadius(
  radiusMeters: number,
  worldSizeMeters: number,
  tileSize = 256,
): number {
  return (radiusMeters / worldSizeMeters) * tileSize;
}

/**
 * Computes 2D Euclidean distance in meters between two DayZ world points.
 */
export function dayzDistanceMeters(
  a: { x: number; z: number },
  b: { x: number; z: number },
): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

/** Formats a DayZ distance nicely (`420 m` or `2.35 km`). */
export function formatDayzDistance(meters: number): string {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2)} km`;
  }
  return `${Math.round(meters)} m`;
}
