'use client';

import { useEffect, useId, useRef } from 'react';
import { Check, CornerUpLeft, CornerUpRight, LocateFixed } from 'lucide-react';
import { triggerHaptic } from '@/lib/native/haptics';
import QiblaCompass from './QiblaCompass';
import { useCompass } from '../../hooks/useCompass';
import { usePrefsStore } from '../../store/prefsStore';
import { cardinalIndex, isFacingQibla, kaabaDistanceKm, normalizeDegrees, savedQiblaBearing, turnBetween } from '../../utils/qiblaDirection';
import '../../qibla-premium.css';

const labels = {
  en: {
    title: 'Qibla direction',
    intro: 'Find the direction to the Kaaba in Makkah.',
    configure: 'Location settings',
    missing: 'Set a location to see the Qibla',
    missingHint: 'Choose your location in Namaz settings. The default city is not used.',
    detecting: 'Waiting for a saved location',
    detectingHint: 'A bearing will appear once a valid location has been saved.',
    ambiguous: 'No unique bearing from this location',
    ambiguousHint: 'Check your saved location. If you are near the Kaaba or the direction is unclear, use local guidance.',
    calculated: 'Calculated bearing to the Kaaba',
    north: 'Clockwise from true north. Use a map that shows true north to find this direction.',
    manual: 'Saved manual location',
    device: 'Saved GPS location',
    moved: 'Check your saved location if you have moved.',
    caption: 'North-up diagram. Not a device heading.',
    live: 'Live compass',
    facing: 'You are facing the Qibla',
    right: (degrees: string) => `Turn right ${degrees}°`,
    left: (degrees: string) => `Turn left ${degrees}°`,
    follow: 'Turn until the Kaaba meets the pointer at the top.',
    hold: 'Keep the phone steady in this direction.',
    heading: 'Phone faces',
    distance: 'Distance to the Kaaba',
    km: 'km',
    starting: 'Starting the compass…',
    waiting: 'No compass reading. Hold the phone flat, away from metal, and move it in a figure eight.',
    unsupported: 'This device has no usable compass. Use the bearing below with a map or a separate compass.',
    denied: 'Compass access was not granted. Allow motion sensors for this site, then try again.',
    'needs-permission': 'Allow the motion sensors to use the live compass.',
    start: 'Start the compass',
    calibrate: 'The compass needs calibration. Move the phone in a figure eight a few times.',
    interference: 'There is magnetic interference nearby. Move away from metal, magnets or a magnetic case.',
    magnetic: 'This browser uses magnetic north, so the direction can be a few degrees off in some places.',
    directions: ['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest'],
    cardinals: ['N', 'E', 'S', 'W'],
  },
  bn: {
    title: 'কিবলার দিক',
    intro: 'মক্কার কাবা কোন দিকে, তা দেখে নিন।',
    configure: 'লোকেশন সেটিংস',
    missing: 'কিবলার দিক জানতে অবস্থান সেট করুন',
    missingHint: 'নামাজের সেটিংসে আপনার অবস্থান বেছে নিন। ডিফল্ট শহর ব্যবহার করা হয় না।',
    detecting: 'অবস্থান সংরক্ষণের অপেক্ষায়',
    detectingHint: 'সঠিক অবস্থান সংরক্ষিত হলে কিবলার দিক দেখাবে।',
    ambiguous: 'এই অবস্থান থেকে নির্দিষ্ট দিক নির্ণয় করা যাচ্ছে না',
    ambiguousHint: 'সংরক্ষিত অবস্থান যাচাই করুন। কাবার কাছে থাকলে বা দিক অস্পষ্ট হলে স্থানীয় নির্দেশনা নিন।',
    calculated: 'কাবার দিকে গণনা করা কোণ',
    north: 'ভৌগোলিক উত্তর থেকে ঘড়ির কাঁটার দিকে মাপা। দিকটি খুঁজতে ভৌগোলিক উত্তর দেখায় এমন মানচিত্র ব্যবহার করুন।',
    manual: 'নিজে বেছে নেওয়া সংরক্ষিত অবস্থান',
    device: 'সংরক্ষিত জিপিএস অবস্থান',
    moved: 'অন্য স্থানে গেলে সংরক্ষিত অবস্থান যাচাই করুন।',
    caption: 'চিত্রে উত্তর ওপরে। এটি ডিভাইস কোন দিকে আছে তা দেখায় না।',
    live: 'লাইভ কম্পাস',
    facing: 'আপনি কিবলামুখী আছেন',
    right: (degrees: string) => `ডানে ${degrees}° ঘুরুন`,
    left: (degrees: string) => `বামে ${degrees}° ঘুরুন`,
    follow: 'কাবার চিহ্নটি ওপরের তীরের সঙ্গে না মেলা পর্যন্ত ঘুরুন।',
    hold: 'ফোনটি এই দিকেই স্থির রাখুন।',
    heading: 'ফোন এখন যেদিকে',
    distance: 'কাবার দূরত্ব',
    km: 'কিমি',
    starting: 'কম্পাস চালু হচ্ছে…',
    waiting: 'কম্পাসের রিডিং পাওয়া যাচ্ছে না। ধাতব জিনিস থেকে দূরে ফোনটি সমতল করে ধরুন এবং ইংরেজি 8-এর মতো ঘোরান।',
    unsupported: 'এই ডিভাইসে ব্যবহারযোগ্য কম্পাস নেই। নিচের কোণটি মানচিত্র বা আলাদা কম্পাসে মিলিয়ে নিন।',
    denied: 'কম্পাস ব্যবহারের অনুমতি পাওয়া যায়নি। মোশন সেন্সরের অনুমতি দিয়ে আবার চেষ্টা করুন।',
    'needs-permission': 'লাইভ কম্পাসের জন্য মোশন সেন্সরের অনুমতি দিন।',
    start: 'কম্পাস চালু করুন',
    calibrate: 'কম্পাস ঠিক করে নেওয়া দরকার। ফোনটি কয়েকবার ইংরেজি 8-এর মতো ঘোরান।',
    interference: 'কাছে চৌম্বক বাধা আছে। ধাতব জিনিস, চুম্বক বা চুম্বকযুক্ত কভার থেকে দূরে যান।',
    magnetic: 'এই ব্রাউজার চৌম্বকীয় উত্তর ব্যবহার করে। কিছু জায়গায় দিক কয়েক ডিগ্রি সরে যেতে পারে।',
    directions: ['উত্তর', 'উত্তর-পূর্ব', 'পূর্ব', 'দক্ষিণ-পূর্ব', 'দক্ষিণ', 'দক্ষিণ-পশ্চিম', 'পশ্চিম', 'উত্তর-পশ্চিম'],
    cardinals: ['উ', 'পূ', 'দ', 'প'],
  },
};

type Copy = (typeof labels)['en'] | (typeof labels)['bn'];

function LiveQibla({ bearing, latitude, longitude, language, copy }: {
  bearing: number; latitude: number; longitude: number; language: 'bn' | 'en'; copy: Copy;
}) {
  const { state, heading, quality, trueNorth, requestAccess } = useCompass(latitude, longitude);
  const wasFacing = useRef(false);
  const live = state === 'live' && heading !== null;
  const turn = live ? turnBetween(heading, bearing) : 0;
  const facing = live && isFacingQibla(turn, wasFacing.current);
  const degrees = Math.round(Math.abs(turn)).toLocaleString(language);
  const shown = live ? normalizeDegrees(Math.round(heading)) : 0;

  useEffect(() => {
    if (facing && !wasFacing.current) void triggerHaptic('success');
    wasFacing.current = facing;
  }, [facing]);

  return (
    <section className="sahn-card qp-live" data-facing={facing || undefined}>
      <figure className="qp-figure">
        <QiblaCompass bearing={bearing} labels={copy.cardinals} heading={live ? heading : null} facing={facing} />
        {!live && <figcaption>{copy.caption}</figcaption>}
      </figure>
      <div className="qp-guide">
        {live ? <>
          <p className="qp-live-badge"><span aria-hidden="true" />{copy.live}</p>
          <p className="qp-turn">
            {facing ? <Check size={26} aria-hidden="true" /> : turn > 0 ? <CornerUpRight size={26} aria-hidden="true" /> : <CornerUpLeft size={26} aria-hidden="true" />}
            <strong>{facing ? copy.facing : turn > 0 ? copy.right(degrees) : copy.left(degrees)}</strong>
          </p>
          <p>{facing ? copy.hold : copy.follow}</p>
          <p className="qp-heading">{copy.heading}: <strong>{shown.toLocaleString(language)}&deg; {copy.directions[cardinalIndex(shown)]}</strong></p>
          {quality !== 'good' && <p className="qp-warning">{copy[quality]}</p>}
          {!trueNorth && <p>{copy.magnetic}</p>}
        </> : <>
          <p role="status">{copy[state as Exclude<typeof state, 'live'>]}</p>
          {(state === 'needs-permission' || state === 'denied') && <button type="button" className="sahn-button sahn-button-primary" onClick={requestAccess}>
            <LocateFixed size={17} aria-hidden="true" />{copy.start}</button>}
        </>}
        {/* The turning angle changes many times a second; a screen reader hears only the arrival. */}
        <p className="sr-only" role="status">{facing ? copy.facing : ''}</p>
      </div>
    </section>
  );
}

type QiblaViewProps = { detecting: boolean; onConfigure: () => void; language?: 'bn' | 'en' };

export default function QiblaView({ detecting, onConfigure, language = 'bn' }: QiblaViewProps) {
  const saved = usePrefsStore(state => state.location);
  const result = savedQiblaBearing(saved);
  const copy = labels[language];
  const titleId = useId();
  const bearingId = useId();
  const unavailable = result.status === 'ambiguous' ? 'ambiguous' : detecting ? 'detecting' : 'missing';
  const place = [saved?.city, saved?.country].filter(part => typeof part === 'string' && part.trim()).join(', ');

  return (
    <section className="qp-root" lang={language} aria-labelledby={titleId}>
      <header className="qp-header">
        <div>
          <h2 id={titleId}>{copy.title}</h2>
          <p>{copy.intro}</p>
        </div>
        <button type="button" className="sahn-button" onClick={onConfigure}>{copy.configure}</button>
      </header>

      {result.status === 'calculated' ? (
        <>
          <LiveQibla bearing={result.bearing} latitude={result.latitude} longitude={result.longitude} language={language} copy={copy} />
          <section className="sahn-card qp-bearing" aria-labelledby={bearingId}>
            <div className="qp-details">
              <h3 id={bearingId}>{copy.calculated}</h3>
              <p className="qp-reading">
                <strong>{normalizeDegrees(Math.round(result.bearing)).toLocaleString(language)}&deg;</strong>{' '}
                <span>{copy.directions[cardinalIndex(result.bearing)]}</span>
              </p>
              <p>{copy.north}</p>
              <dl className="qp-origin">
                <dt>{copy.distance}</dt>
                <dd>{Math.round(kaabaDistanceKm(result.latitude, result.longitude)).toLocaleString(language)} {copy.km}</dd>
                <dt>{copy[result.source]}</dt>
                {place && <dd>{place}</dd>}
                <dd className="qp-coordinates">
                  <bdi>{result.latitude.toLocaleString(language, { maximumFractionDigits: 4 })}&deg;</bdi>,{' '}
                  <bdi>{result.longitude.toLocaleString(language, { maximumFractionDigits: 4 })}&deg;</bdi>
                </dd>
              </dl>
              <p>{copy.moved}</p>
            </div>
          </section>
        </>
      ) : (
        <div className="sahn-card qp-empty" role="status">
          <h3>{copy[unavailable]}</h3>
          <p>{copy[`${unavailable}Hint`]}</p>
        </div>
      )}
    </section>
  );
}
