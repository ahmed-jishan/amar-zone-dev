'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { ORIENTATION_FRESH_MS, readDeviceOrientation, type OrientationReading } from '../../utils/qiblaDirection';

const labels = {
  en: {
    title: 'Device orientation',
    about: 'This optional angle is measured clockwise from the device’s north, which may be magnetic. It does not change the Qibla diagram.',
    start: 'Check device orientation',
    stop: 'Turn off sensor',
    off: 'Sensor is off.',
    requesting: 'Requesting sensor access.',
    denied: 'Sensor access was not granted. The calculated bearing is still available.',
    unsupported: 'This browser does not provide the required orientation controls.',
    listening: 'No usable reading right now. Try holding your phone nearly flat, screen up, in its default portrait orientation.',
    live: 'Live device orientation (approximate)',
    top: 'Direction of the top of the screen',
  },
  bn: {
    title: 'ডিভাইস কোন দিকে আছে',
    about: 'এই ঐচ্ছিক কোণটি ডিভাইসের ধরা উত্তর থেকে ঘড়ির কাঁটার দিকে মাপা। সেটি চৌম্বকীয় উত্তরও হতে পারে। এটি কিবলার চিত্র বদলায় না।',
    start: 'ডিভাইসের দিক পরীক্ষা করুন',
    stop: 'সেন্সর বন্ধ করুন',
    off: 'সেন্সর বন্ধ আছে।',
    requesting: 'সেন্সর ব্যবহারের অনুমতি চাওয়া হচ্ছে।',
    denied: 'সেন্সর ব্যবহারের অনুমতি পাওয়া যায়নি। গণনা করা কিবলার দিক দেখা যাবে।',
    unsupported: 'এই ব্রাউজারে প্রয়োজনীয় দিক নির্ণয়ের সুবিধা নেই।',
    listening: 'এখন ব্যবহারযোগ্য রিডিং নেই। ফোনটি স্বাভাবিক খাড়া বিন্যাসে রাখুন এবং পর্দা ওপরের দিকে রেখে প্রায় সমতল করে ধরুন।',
    live: 'ডিভাইসের লাইভ দিক (আনুমানিক)',
    top: 'পর্দার ওপরের প্রান্ত যেদিকে',
  },
};

type Access = 'off' | 'requesting' | 'listening' | 'denied' | 'unsupported';
type OrientationAPI = typeof DeviceOrientationEvent & {
  requestPermission?: (absolute: boolean) => Promise<PermissionState>;
};

const ABSOLUTE_EVENT = 'deviceorientationabsolute';

export default function DeviceOrientation({ language }: { language: 'bn' | 'en' }) {
  const [access, setAccess] = useState<Access>('off');
  const [heading, setHeading] = useState<number | null>(null);
  const pending = useRef(false);
  const titleId = useId();
  const copy = labels[language];
  const listening = access === 'listening';
  const live = listening && heading !== null;

  async function toggleSensor() {
    if (listening) {
      setHeading(null);
      setAccess('off');
      return;
    }
    if (pending.current || document.visibilityState !== 'visible') return;
    const api: OrientationAPI | undefined = window.DeviceOrientationEvent;
    if (!window.isSecureContext || !api || !(('on' + ABSOLUTE_EVENT) in window) || !window.screen.orientation) {
      setAccess('unsupported');
      return;
    }

    pending.current = true;
    setAccess('requesting');
    try {
      const granted = typeof api.requestPermission !== 'function' || await api.requestPermission(true) === 'granted';
      setAccess(granted ? 'listening' : 'denied');
    } catch {
      setAccess('denied');
    } finally {
      pending.current = false;
    }
  }

  useEffect(() => {
    if (!listening) return;
    const screen = window.screen.orientation;
    let since = performance.now();
    let previous: OrientationReading | null = null;
    let expiry: number | undefined;
    let nextDisplayAt = 0;

    function clearReading() {
      previous = null;
      window.clearTimeout(expiry);
      expiry = undefined;
      nextDisplayAt = 0;
      setHeading(null);
    }

    function expireReading() {
      const remaining = (previous?.timeStamp ?? 0) + ORIENTATION_FRESH_MS - performance.now();
      if (previous?.confirmed && remaining > 0) expiry = window.setTimeout(expireReading, remaining);
      else clearReading();
    }

    function read(event: DeviceOrientationEvent) {
      const now = performance.now();
      const next = readDeviceOrientation(event, {
        now,
        since,
        visible: document.visibilityState === 'visible',
        screenAngle: screen.angle,
        screenType: screen.type,
      }, previous);
      if (!next?.confirmed) clearReading();
      previous = next;
      if (!next?.confirmed) return;

      if (now >= nextDisplayAt) {
        setHeading((Math.round(next.heading / 5) * 5) % 360);
        nextDisplayAt = now + 200;
      }
      if (expiry === undefined) {
        expiry = window.setTimeout(expireReading, next.timeStamp + ORIENTATION_FRESH_MS - now);
      }
    }

    function reset() {
      since = performance.now();
      clearReading();
    }

    function pause() {
      window.removeEventListener(ABSOLUTE_EVENT, read);
      reset();
    }

    function syncVisibility() {
      pause();
      if (document.visibilityState === 'visible') window.addEventListener(ABSOLUTE_EVENT, read);
    }

    screen.addEventListener('change', reset);
    document.addEventListener('visibilitychange', syncVisibility);
    window.addEventListener('pagehide', pause);
    window.addEventListener('pageshow', syncVisibility);
    syncVisibility();
    return () => {
      screen.removeEventListener('change', reset);
      document.removeEventListener('visibilitychange', syncVisibility);
      window.removeEventListener('pagehide', pause);
      window.removeEventListener('pageshow', syncVisibility);
      window.removeEventListener(ABSOLUTE_EVENT, read);
      window.clearTimeout(expiry);
    };
  }, [listening]);

  return (
    <section className="sahn-card qp-sensor" aria-labelledby={titleId}>
      <div className="qp-sensor-copy">
        <h3 id={titleId}>{copy.title}</h3>
        <p>{copy.about}</p>
        <p className="qp-sensor-status" role="status">{live ? copy.live : copy[access]}</p>
        {live && <p>{copy.top}: <strong>{heading.toLocaleString(language)}&deg;</strong></p>}
      </div>
      <button type="button" className="sahn-button" onClick={toggleSensor} aria-disabled={access === 'requesting'}>
        {listening ? copy.stop : copy.start}
      </button>
    </section>
  );
}
