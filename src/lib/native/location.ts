'use client';

import { Capacitor, registerPlugin } from '@capacitor/core';
import { Geolocation, type Position } from '@capacitor/geolocation';
import type { PrayerLocation } from '@/features/namaz/types/prayer.types';

export type NativeLocationStatus = 'granted' | 'denied' | 'prompt' | 'unsupported';

type AddressParts = Partial<Record<'building' | 'feature' | 'houseNumber' | 'road' | 'neighborhood' | 'city' | 'district' | 'region' | 'postalCode' | 'country' | 'formatted', string>> & {
  latitude?: number;
  longitude?: number;
  publicPlace?: boolean;
};
export type DevicePrayerAddress = { label: string; precision: 'address' | 'nearby' | 'area' };
const precisionRank = { address: 3, nearby: 2, area: 1 };
const PrayerAddress = registerPlugin<{
  reverse(options: { latitude: number; longitude: number; language: 'bn' | 'en' }): Promise<AddressParts | { matches: AddressParts[] } | undefined>;
}>('PrayerAddress');

export class LocationPermissionError extends Error {
  constructor(message = 'Location permission is required to detect your current position.') {
    super(message);
    this.name = 'LocationPermissionError';
  }
}

export function isNativeApp() {
  return typeof window !== 'undefined' && Capacitor.isNativePlatform();
}

function permissionFromCapacitor(value?: string): NativeLocationStatus {
  if (value === 'granted') return 'granted';
  if (value === 'denied') return 'denied';
  return 'prompt';
}

function toPrayerLocation(position: Position | GeolocationPosition): PrayerLocation {
  return {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    accuracy: position.coords.accuracy ?? undefined,
    source: 'device',
    updatedAt: Date.now(),
  };
}

function cleanAddressPart(value: unknown) {
  return (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '') || undefined;
}

function uniqueParts(parts: Array<string | undefined>) {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of parts) {
    const value = cleanAddressPart(part);
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(value);
  }
  return result;
}

export function formatDevicePrayerAddress(parts: AddressParts, accuracy?: number, preferNearby = false): DevicePrayerAddress | null {
  const locality = uniqueParts([parts.neighborhood, parts.city, parts.district, parts.region]);
  const area = uniqueParts([...locality, parts.country]);
  const feature = cleanAddressPart(parts.feature);
  const name = cleanAddressPart(parts.building) || (feature && !/^[0-9\u09e6-\u09ef]+[a-z0-9/-]*$/i.test(feature) ? feature : undefined);
  const house = cleanAddressPart(parts.houseNumber);
  const road = cleanAddressPart(parts.road);
  const nonArea = (part: string) => !area.some(areaPart => areaPart.toLowerCase() === part.toLowerCase());
  if (!hasStreetAccuracy(accuracy)) {
    // Never present a house number from a coarse or distant match as the user's address.
    const nearby = uniqueParts([parts.publicPlace ? name : undefined, road]).filter(nonArea);
    if ((preferNearby || !locality.length) && nearby.length) return { label: uniqueParts([...nearby, ...area]).join(', '), precision: 'nearby' };
    return area.length ? { label: area.join(', '), precision: 'area' } : null;
  }

  const city = cleanAddressPart(parts.city);
  const postal = cleanAddressPart(parts.postalCode);
  const postalArea = city && postal ? area.map(part => part.toLowerCase() === city.toLowerCase()
    ? (part.toLowerCase().endsWith(` ${postal.toLowerCase()}`) ? part : `${part} ${postal}`) : part)
    : uniqueParts([...locality, postal, parts.country]);
  if (house && road) {
    const street = uniqueParts([house, road]).join(' ');
    const building = name && nonArea(name) && name.toLowerCase() !== road.toLowerCase() ? name : undefined;
    return { label: uniqueParts([building, street, ...postalArea]).join(', '), precision: 'address' };
  }
  const formatted = cleanAddressPart(parts.formatted);
  const knownArea = new Set(uniqueParts([...area, ...postalArea, postal]).map(part => part.toLowerCase()));
  if (formatted && formatted.split(',').some(part => !knownArea.has(part.trim().toLowerCase()))) {
    const prefix = name && nonArea(name) && !formatted.toLowerCase().includes(name.toLowerCase()) ? name : undefined;
    return { label: uniqueParts([prefix, formatted]).join(', '), precision: 'nearby' };
  }
  const nearby = uniqueParts([name, road]).filter(nonArea);
  if (nearby.length) return { label: uniqueParts([...nearby, ...postalArea]).join(', '), precision: 'nearby' };
  return area.length ? { label: area.join(', '), precision: 'area' } : null;
}

export function betterPrayerAddress(candidate: DevicePrayerAddress | null, current: DevicePrayerAddress | null) {
  if (!candidate) return false;
  if (!current) return true;
  const difference = precisionRank[candidate.precision] - precisionRank[current.precision];
  return difference > 0 || (difference === 0 && candidate.label.split(',').length > current.label.split(',').length);
}

export function selectPrayerAddress(matches: AddressParts[], fix: PrayerLocation, requireMatchCoordinates = false): DevicePrayerAddress | null {
  let best: { address: DevicePrayerAddress; distance: number } | undefined;
  for (const parts of matches) {
    if (!parts) continue;
    let distance = Infinity;
    const { latitude, longitude } = parts;
    if (typeof latitude === 'number' && typeof longitude === 'number' && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) {
      const rad = Math.PI / 180;
      const a = Math.sin((latitude - fix.latitude) * rad / 2) ** 2
        + Math.cos(fix.latitude * rad) * Math.cos(latitude * rad) * Math.sin((longitude - fix.longitude) * rad / 2) ** 2;
      distance = 12_742_000 * Math.asin(Math.sqrt(Math.min(1, a)));
    }
    const accuracy = fix.accuracy ?? Infinity;
    const tooFar = Number.isFinite(distance) ? distance > Math.max(25, accuracy) : requireMatchCoordinates;
    const nearby = hasStreetAccuracy(accuracy) ? tooFar && distance <= 1000
      : accuracy <= 250 && distance <= Math.min(accuracy, 100);
    const address = formatDevicePrayerAddress(parts, tooFar ? undefined : accuracy, nearby);
    if (!address) continue;
    if (!best || precisionRank[address.precision] > precisionRank[best.address.precision]
      || (address.precision === best.address.precision && (distance < best.distance
        || (distance === best.distance && betterPrayerAddress(address, best.address))))) best = { address, distance };
  }
  return best?.address ?? null;
}

function hasStreetAccuracy(accuracy?: number) {
  return typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy > 0 && accuracy <= 100;
}

export function formatPrayerCoordinates({ latitude, longitude }: PrayerLocation) {
  return `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
}

export function formatPrayerLocation(location: PrayerLocation) {
  const lines = location.addressLines?.filter(Boolean);
  if (lines?.length) return lines.join(', ');
  if (location.displayName) return location.displayName;
  return uniqueParts([
    location.streetAddress,
    location.neighborhood,
    location.subLocality,
    location.city,
    location.district || location.region,
    location.country,
  ]).join(', ') || formatPrayerCoordinates(location);
}

export async function requestLocationPermission(): Promise<NativeLocationStatus> {
  if (typeof window === 'undefined') return 'unsupported';

  if (isNativeApp()) {
    const current = await Geolocation.checkPermissions();
    if (current.location === 'granted' || current.coarseLocation === 'granted') return 'granted';

    const requested = await Geolocation.requestPermissions({ permissions: ['location'] });
    return requested.location === 'granted' || requested.coarseLocation === 'granted'
      ? 'granted'
      : permissionFromCapacitor(requested.location);
  }

  if (!navigator.geolocation) return 'unsupported';
  if (!navigator.permissions?.query) return 'prompt';

  try {
    const status = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
    if (status.state === 'granted') return 'granted';
    if (status.state === 'denied') return 'denied';
    return 'prompt';
  } catch {
    return 'prompt';
  }
}

export async function getCurrentPrayerLocation(): Promise<PrayerLocation> {
  if (typeof window === 'undefined') {
    throw new Error('Location is only available in the app.');
  }

  if (isNativeApp()) {
    const permission = await requestLocationPermission();
    if (permission === 'denied') throw new LocationPermissionError();
    if (permission === 'unsupported') throw new Error('Location is not available on this device.');

    const position = await Geolocation.getCurrentPosition({
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 0,
    });
    return toPrayerLocation(position);
  }

  if (!navigator.geolocation) {
    throw new Error('Location is not supported in this browser.');
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => resolve(toPrayerLocation(position)),
      (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          reject(new LocationPermissionError('Location permission was denied.'));
          return;
        }
        reject(new Error(error.message || 'Unable to detect location.'));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });
}

export async function watchPrayerLocation(
  onPosition: (location: PrayerLocation) => void,
  onError: (error: Error) => void
): Promise<() => void> {
  if (isNativeApp()) {
    const permission = await requestLocationPermission();
    if (permission === 'denied') throw new LocationPermissionError();

    const watchId = await Geolocation.watchPosition(
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
      (position, error) => {
        if (error) {
          onError(new Error(error.message || 'Unable to watch location.'));
          return;
        }
        if (position) onPosition(toPrayerLocation(position));
      }
    );

    return () => {
      void Geolocation.clearWatch({ id: watchId });
    };
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error('Location is not supported in this browser.');
  }

  const watchId = navigator.geolocation.watchPosition(
    (position) => onPosition(toPrayerLocation(position)),
    (error) => onError(new Error(error.message || 'Unable to watch location.')),
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
  );

  return () => navigator.geolocation.clearWatch(watchId);
}

export function prayerAddressLookupAvailable() {
  return typeof window !== 'undefined' && Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('PrayerAddress');
}

export async function reverseGeocodeLocation(fix: PrayerLocation, language: 'bn' | 'en') {
  const { latitude, longitude } = fix;
  const address = await PrayerAddress.reverse({ latitude, longitude, language });
  return address ? selectPrayerAddress('matches' in address ? address.matches : [address], fix) : null;
}

export async function reverseOnlinePrayerAddress(fix: PrayerLocation, language: 'bn' | 'en', signal: AbortSignal) {
  const { latitude, longitude, accuracy } = fix;
  const precise = hasStreetAccuracy(accuracy);
  const decimals = precise ? 5 : 3;
  const uncertainty = typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy > 0 ? accuracy : 250;
  const radius = Math.min(5, Math.max(.8, uncertainty / 1000 + .12));
  const url = new URL('https://photon.komoot.io/reverse');
  url.search = new URLSearchParams({ lat: latitude.toFixed(decimals), lon: longitude.toFixed(decimals), limit: '5', radius: radius.toFixed(2) }).toString();
  if (language === 'en') url.searchParams.set('lang', 'en');
  const response = await fetch(url, { signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' });
  if (!response.ok) throw new Error('Online address lookup failed');
  const { features } = await response.json() as { features?: Array<{ properties?: Record<string, unknown>; geometry?: { coordinates?: [number, number] } }> };
  if (!Array.isArray(features)) return null;
  const matches = features.slice(0, 5).flatMap(match => {
    const place = match?.properties;
    if (!place) return [];
    const value = (key: string) => cleanAddressPart(place[key]);
    const name = value('name');
    const types = [value('type'), value('osm_value')];
    const isLocality = ['locality', 'neighbourhood', 'quarter', 'suburb', 'district', 'hamlet'].some(level => types.includes(level));
    const isCity = ['city', 'town', 'village'].some(level => types.includes(level));
    const point = match.geometry?.coordinates;
    return [{
      feature: name, houseNumber: value('housenumber'), road: value('street'),
      neighborhood: value('locality') ?? value('district') ?? (isLocality ? name : undefined),
      city: value('city') ?? (isCity ? name : undefined), district: value('county') ?? value('district'), region: value('state'),
      country: value('country'), postalCode: value('postcode'), latitude: point?.[1], longitude: point?.[0],
      publicPlace: ['amenity', 'historic', 'leisure', 'tourism'].some(kind => kind === value('osm_key')),
    }];
  });
  return selectPrayerAddress(matches, fix, true);
}
