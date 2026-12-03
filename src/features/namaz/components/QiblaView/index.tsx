'use client';

import { useId } from 'react';
import QiblaCompass from './QiblaCompass';
import DeviceOrientation from './DeviceOrientation';
import { usePrefsStore } from '../../store/prefsStore';
import { cardinalIndex, normalizeDegrees, savedQiblaBearing } from '../../utils/qiblaDirection';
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
    directions: ['উত্তর', 'উত্তর-পূর্ব', 'পূর্ব', 'দক্ষিণ-পূর্ব', 'দক্ষিণ', 'দক্ষিণ-পশ্চিম', 'পশ্চিম', 'উত্তর-পশ্চিম'],
    cardinals: ['উ', 'পূ', 'দ', 'প'],
  },
};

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
          <section className="sahn-card qp-bearing" aria-labelledby={bearingId}>
            <div className="qp-details">
              <h3 id={bearingId}>{copy.calculated}</h3>
              <p className="qp-reading">
                <strong>{normalizeDegrees(Math.round(result.bearing)).toLocaleString(language)}&deg;</strong>{' '}
                <span>{copy.directions[cardinalIndex(result.bearing)]}</span>
              </p>
              <p>{copy.north}</p>
              <dl className="qp-origin">
                <dt>{copy[result.source]}</dt>
                {place && <dd>{place}</dd>}
                <dd className="qp-coordinates">
                  <bdi>{result.latitude.toLocaleString(language, { maximumFractionDigits: 4 })}&deg;</bdi>,{' '}
                  <bdi>{result.longitude.toLocaleString(language, { maximumFractionDigits: 4 })}&deg;</bdi>
                </dd>
              </dl>
              <p>{copy.moved}</p>
            </div>
            <figure className="qp-figure">
              <QiblaCompass bearing={result.bearing} labels={copy.cardinals} />
              <figcaption>{copy.caption}</figcaption>
            </figure>
          </section>
          <DeviceOrientation language={language} />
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
