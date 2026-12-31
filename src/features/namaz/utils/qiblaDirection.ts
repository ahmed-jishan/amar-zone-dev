import type { PrayerLocation } from '../types/prayer.types';

const KAABA = {
  latitude: 21.422487,
  longitude: 39.826206,
};

const RAD = Math.PI / 180;

export function normalizeDegrees(degrees: number): number {
  return ((degrees % 360) + 360) % 360;
}

function validCoordinates(latitude: number, longitude: number): boolean {
  return Number.isFinite(latitude) && Math.abs(latitude) <= 90
    && Number.isFinite(longitude) && Math.abs(longitude) <= 180;
}

export function calculateQiblaDirection(latitude: number, longitude: number, uncertaintyMeters = 0): number {
  if (!validCoordinates(latitude, longitude) || !Number.isFinite(uncertaintyMeters) || uncertaintyMeters < 0) return NaN;
  const lat = latitude * RAD;
  const kaabaLat = KAABA.latitude * RAD;
  const deltaLng = (KAABA.longitude - longitude) * RAD;
  const east = Math.sin(deltaLng) * Math.cos(kaabaLat);
  const north = Math.cos(lat) * Math.sin(kaabaLat) - Math.sin(lat) * Math.cos(kaabaLat) * Math.cos(deltaLng);

  // Require clearance from the poles, Kaaba and antipode. The minimum is about 64 m.
  const clearance = Math.max(0.00001, uncertaintyMeters / 6_371_000);
  if (Math.PI / 2 - Math.abs(lat) <= clearance || Math.hypot(east, north) <= Math.sin(clearance)) return NaN;
  return normalizeDegrees(Math.atan2(east, north) / RAD);
}

export function savedQiblaBearing(location: Pick<PrayerLocation, 'source' | 'latitude' | 'longitude' | 'accuracy'> | null | undefined) {
  if (location?.source !== 'manual' && location?.source !== 'device') return { status: 'missing' } as const;
  const { source, latitude, longitude } = location;
  if (!validCoordinates(latitude, longitude)) return { status: 'missing' } as const;
  const bearing = calculateQiblaDirection(latitude, longitude, source === 'device' ? location.accuracy : undefined);
  return Number.isFinite(bearing)
    ? { status: 'calculated', bearing, source, latitude, longitude } as const
    : { status: 'ambiguous' } as const;
}

export function cardinalIndex(degrees: number): number {
  return Math.round(normalizeDegrees(degrees) / 45) % 8;
}

export function compassPoint(degrees: number, radius: number) {
  const angle = degrees * RAD;
  return { x: radius * Math.sin(angle), y: -radius * Math.cos(angle) };
}

export function kaabaDistanceKm(latitude: number, longitude: number): number {
  const lat = latitude * RAD, kaabaLat = KAABA.latitude * RAD;
  const a = Math.sin((kaabaLat - lat) / 2) ** 2
    + Math.cos(lat) * Math.cos(kaabaLat) * Math.sin((KAABA.longitude - longitude) * RAD / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Signed shortest turn from one direction to another: positive is clockwise (right), in (-180, 180]. */
export function turnBetween(from: number, to: number): number {
  const turn = normalizeDegrees(to - from);
  return turn > 180 ? turn - 360 : turn;
}

/** W3C device orientation angles as a row-major device-to-world matrix (east, north, up). */
export function orientationMatrix(alpha: number, beta: number, gamma: number): number[] {
  const [ca, sa] = [Math.cos(alpha * RAD), Math.sin(alpha * RAD)];
  const [cb, sb] = [Math.cos(beta * RAD), Math.sin(beta * RAD)];
  const [cg, sg] = [Math.cos(gamma * RAD), Math.sin(gamma * RAD)];
  return [
    ca * cg - sa * sb * sg, -sa * cb, ca * sg + sa * sb * cg,
    sa * cg + ca * sb * sg, ca * cb, sa * sg - ca * sb * cg,
    -cb * sg, sb, cb * cg,
  ];
}

/**
 * The direction the user faces, clockwise from the matrix's north. Lying flat that is where the top of
 * the screen points; held upright, the top points at the sky, so it is where the back of the phone points.
 */
export function screenHeading(matrix: readonly number[], screenAngle = 0): number {
  if (matrix.length !== 9 || !matrix.every(Number.isFinite)) return NaN;
  const x = Math.round(Math.sin(screenAngle * RAD)), y = Math.round(Math.cos(screenAngle * RAD));
  const up = [0, 3, 6].map(row => matrix[row] * x + matrix[row + 1] * y);
  const [east, north] = Math.abs(up[2]) < Math.SQRT1_2 ? up : [-matrix[2], -matrix[5]];
  return Math.hypot(east, north) < 0.2 ? NaN : normalizeDegrees(Math.atan2(east, north) / RAD);
}

/** Follows a new heading without jitter. The result is unwrapped, so a dial never spins the long way past north. */
export function followHeading(previous: number | null, next: number): number {
  if (previous === null) return next;
  const turn = turnBetween(previous, next);
  // Settle small sensor noise, but keep up with a real turn.
  return previous + turn * Math.min(1, 0.15 + Math.abs(turn) / 60);
}

export const QIBLA_ALIGNED_DEGREES = 4;

/** Alignment is released a little later than it is reached, so it does not flicker at the edge. */
export function isFacingQibla(turn: number, wasFacing: boolean): boolean {
  return Math.abs(turn) <= QIBLA_ALIGNED_DEGREES + (wasFacing ? 3 : 0);
}

export type CompassQuality = 'good' | 'calibrate' | 'interference';

/** Android accuracy is 0 (unreliable) to 3 (high), -1 when unknown. Earth's field is about 25 to 65 microtesla. */
export function compassQuality(accuracy: number, field: number): CompassQuality {
  if (field >= 0 && (field < 18 || field > 75)) return 'interference';
  return accuracy === 0 || accuracy === 1 ? 'calibrate' : 'good';
}
