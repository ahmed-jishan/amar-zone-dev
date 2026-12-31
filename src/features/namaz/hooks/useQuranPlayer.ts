'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { SURAHS } from '../data/surahs';
import { QuranReader } from '../services/quranPlayerService';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import { quranCopy, quranNumber } from '../components/QuranView/copy';
import { usePrefsStore } from '../store/prefsStore';
import { addQuranMediaActionListener, hideQuranMediaNotification, updateQuranMediaNotification } from '@/lib/native/quranMedia';

let notificationQueue = Promise.resolve();
const prefetchAudio = (url: string) => { void fetch(url, { mode: 'no-cors' }).catch(() => undefined); };

export function useQuranPlayer() {
  const [reader] = useState(() => new QuranReader(undefined, undefined, undefined, prefetchAudio));
  const state = useSyncExternalStore(reader.subscribe, reader.snapshot, reader.snapshot);
  const reciter = usePrefsStore(s => s.quranReciter);
  useEffect(() => { reader.setReciter(reciter); }, [reader, reciter]);
  useEffect(() => () => reader.close(), [reader]);

  const language = useSettingsStore(s => s.language === 'bn' ? 'bn' : 'en');
  const { surah, audioAyah: ayah, audioPending, playing, playbackId } = state;

  // The controls live as long as the recitation, not as long as one ayah.
  useEffect(() => {
    if (!playbackId) return;
    let current = true;
    let handle: Awaited<ReturnType<typeof addQuranMediaActionListener>>;
    void addQuranMediaActionListener(event => { if (current) reader.mediaAction(event); }).then(result => {
      if (current) handle = result;
      else void result?.remove();
    }).catch(() => undefined);
    const session = navigator.mediaSession;
    const setHandler = (action: MediaSessionAction, handler: (() => void) | null) => {
      try { session?.setActionHandler(action, handler); } catch { /* Unsupported browser action. */ }
    };
    const handlers = { play: () => void reader.resume(), pause: reader.pause, stop: reader.stop, nexttrack: () => reader.adjacent(1), previoustrack: () => reader.adjacent(-1) };
    for (const [action, handler] of Object.entries(handlers)) setHandler(action as MediaSessionAction, handler);
    return () => {
      current = false;
      void handle?.remove();
      for (const action of Object.keys(handlers)) setHandler(action as MediaSessionAction, null);
      if (session) { session.metadata = null; session.playbackState = 'none'; }
      notificationQueue = notificationQueue.then(hideQuranMediaNotification).catch(() => undefined);
    };
  }, [reader, playbackId]);

  useEffect(() => {
    // Until the first sound there is nothing to control. Later loading keeps the last notification.
    if (!playbackId || !surah || !ayah || (audioPending && !playing)) return;
    const copy = quranCopy[language], number = quranNumber[language];
    const title = surah.transliteration, subtitle = copy.position(number(ayah), number(surah.verses));
    const session = navigator.mediaSession;
    if (session) {
      if (typeof MediaMetadata !== 'undefined') session.metadata = new MediaMetadata({ title, artist: subtitle, album: copy.title });
      session.playbackState = playing ? 'playing' : 'paused';
    }
    let current = true;
    notificationQueue = notificationQueue.then(async () => {
      if (current && reader.snapshot().playbackId === playbackId) await updateQuranMediaNotification({ playbackId, title, subtitle, playing, language,
        hasPrevious: surah.number > 1 || ayah > 1, hasNext: surah.number < SURAHS.length || ayah < surah.verses, hasNextSurah: surah.number < SURAHS.length });
    }).catch(() => undefined);
    return () => { current = false; };
  }, [reader, playbackId, surah, ayah, audioPending, playing, language]);
  return { reader, state };
}
