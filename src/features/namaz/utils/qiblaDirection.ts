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

export const ORIENTATION_FRESH_MS = 2000;

type OrientationEvent = Pick<DeviceOrientationEvent, 'type' | 'absolute' | 'isTrusted' | 'alpha' | 'beta' | 'gamma' | 'timeStamp'>
  & { webkitCompassAccuracy?: number };

type OrientationContext = {
  now: number;
  since: number;
  visible: boolean;
  screenAngle: number | undefined;
  screenType: string | undefined;
};

export type OrientationReading = { heading: number; timeStamp: number; confirmed: boolean };

export function readDeviceOrientation(
  event: OrientationEvent,
  { now, since, visible, screenAngle, screenType }: OrientationContext,
  previous: OrientationReading | null,
): OrientationReading | null {
  const { type, absolute, isTrusted, alpha, beta, gamma, timeStamp, webkitCompassAccuracy } = event;
  if (!visible || screenAngle !== 0 || screenType !== 'portrait-primary'
    || type !== 'deviceorientationabsolute' || absolute !== true || isTrusted !== true) return null;
  if (!Number.isFinite(timeStamp) || timeStamp <= since || timeStamp > now || now - timeStamp >= ORIENTATION_FRESH_MS
    || (previous && timeStamp <= previous.timeStamp)) return null;
  if (alpha === null || !Number.isFinite(alpha) || alpha < 0 || alpha >= 360
    || beta === null || !Number.isFinite(beta) || Math.abs(beta) > 15
    || gamma === null || !Number.isFinite(gamma) || Math.abs(gamma) > 15) return null;
  if (webkitCompassAccuracy !== undefined
    && (!Number.isFinite(webkitCompassAccuracy) || webkitCompassAccuracy < 0 || webkitCompassAccuracy > 15)) return null;

  // For a face-up device in its natural portrait orientation, the projected top edge is -alpha.
  const heading = normalizeDegrees(-alpha);
  const confirmed = previous !== null && now - previous.timeStamp < ORIENTATION_FRESH_MS
    && Math.abs(normalizeDegrees(heading - previous.heading + 180) - 180) <= 25;
  return { heading, timeStamp, confirmed };
}
