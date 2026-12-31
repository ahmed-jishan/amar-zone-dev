import { useCallback, useEffect, useState } from 'react';
import { isNativeCompassSupported, watchNativeCompass } from '@/lib/native/compass';
import { compassQuality, followHeading, normalizeDegrees, orientationMatrix, screenHeading, type CompassQuality } from '../utils/qiblaDirection';

type CompassState = 'starting' | 'needs-permission' | 'denied' | 'unsupported' | 'waiting' | 'live';
type OrientationAPI = typeof DeviceOrientationEvent & { requestPermission?: (absolute?: boolean) => Promise<PermissionState> };

export interface CompassView {
  state: CompassState;
  /** Unwrapped degrees clockwise from north, so it can be animated across 360. Null unless live. */
  heading: number | null;
  quality: CompassQuality;
  /** False when only magnetic north is known, as in a browser. */
  trueNorth: boolean;
}

const STALE_MS = 2500;
const FRAME_MS = 50;
const initial: CompassView = { state: 'starting', heading: null, quality: 'good', trueNorth: false };

/** Follows the phone's compass while the calling view is mounted and visible. */
export function useCompass(latitude: number, longitude: number) {
  const [view, setView] = useState<CompassView>(initial);
  const [granted, setGranted] = useState(false);

  const requestAccess = useCallback(async () => {
    try {
      const allowed = await (window.DeviceOrientationEvent as OrientationAPI).requestPermission?.(true);
      if (allowed === 'granted') setGranted(true);
      else setView({ ...initial, state: 'denied' });
    } catch {
      setView({ ...initial, state: 'denied' });
    }
  }, []);

  useEffect(() => {
    let smooth: number | null = null;
    let readAt = 0;
    let shownAt = 0;
    const began = performance.now();
    const show = (heading: number, quality: CompassQuality, trueNorth: boolean) => {
      if (!Number.isFinite(heading)) return;
      const now = performance.now();
      smooth = followHeading(now - readAt < STALE_MS ? smooth : null, normalizeDegrees(heading));
      readAt = now;
      if (now - shownAt < FRAME_MS) return;
      shownAt = now;
      setView({ state: 'live', heading: smooth, quality, trueNorth });
    };
    const screenAngle = () => window.screen.orientation?.angle ?? 0;
    const end = (state: CompassState) => setView({ ...initial, state });

    // A stopped sensor must not leave a frozen dial that still looks live.
    const watchdog = window.setInterval(() => {
      if (performance.now() - Math.max(readAt, began) < STALE_MS) return;
      setView(old => old.state === 'live' || old.state === 'starting' ? { ...initial, state: 'waiting' } : old);
    }, 500);

    let stop = () => {};
    if (isNativeCompassSupported()) {
      stop = watchNativeCompass({ latitude, longitude },
        sample => show(screenHeading(sample.matrix, screenAngle()) + sample.declination, compassQuality(sample.accuracy, sample.field), true),
        () => end('unsupported'));
    } else {
      const api = window.DeviceOrientationEvent as OrientationAPI | undefined;
      if (!api || !window.isSecureContext) end('unsupported');
      else if (typeof api.requestPermission === 'function' && !granted) end('needs-permission');
      else {
        const type = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
        const read = (event: Event) => {
          const { alpha, beta, gamma, absolute, webkitCompassHeading, webkitCompassAccuracy } =
            event as DeviceOrientationEvent & { webkitCompassHeading?: number; webkitCompassAccuracy?: number };
          if (typeof webkitCompassHeading === 'number') {
            if (webkitCompassHeading < 0) return;
            show(webkitCompassHeading + screenAngle(), (webkitCompassAccuracy ?? 0) < 0 || (webkitCompassAccuracy ?? 0) > 20 ? 'calibrate' : 'good', false);
          } else if (absolute && alpha !== null && beta !== null && gamma !== null) {
            // A relative angle starts from an arbitrary direction and can never find the Qibla.
            show(screenHeading(orientationMatrix(alpha, beta, gamma), screenAngle()), 'good', false);
          }
        };
        window.addEventListener(type, read);
        stop = () => window.removeEventListener(type, read);
      }
    }
    return () => { window.clearInterval(watchdog); stop(); };
  }, [latitude, longitude, granted]);

  return { ...view, requestAccess };
}
