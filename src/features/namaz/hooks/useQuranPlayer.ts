'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { QuranReader } from '../services/quranPlayerService';
import { usePrefsStore } from '../store/prefsStore';
import { addQuranMediaActionListener, hideQuranMediaNotification, updateQuranMediaNotification } from '@/lib/native/quranMedia';

let notificationQueue = Promise.resolve();

export function useQuranPlayer() {
  const [reader] = useState(() => new QuranReader());
  const state = useSyncExternalStore(reader.subscribe, reader.snapshot, reader.snapshot);
  const reciter = usePrefsStore(s => s.quranReciter);
  useEffect(() => { reader.setReciter(reciter); }, [reader, reciter]);
  useEffect(() => () => reader.close(), [reader]);

  useEffect(() => {
    if (!state.playbackId) return;
    let current = true;
    let handle: Awaited<ReturnType<typeof addQuranMediaActionListener>>;
    void addQuranMediaActionListener(event => { if (current) reader.mediaAction(event); }).then(result => {
      if (current) handle = result;
      else void result?.remove();
    }).catch(() => undefined);
    return () => {
      current = false;
      void handle?.remove();
      notificationQueue = notificationQueue.then(hideQuranMediaNotification).catch(() => undefined);
    };
  }, [reader, state.playbackId]);

  useEffect(() => {
    const { surah, audioAyah: ayah, audioPending, playing, playbackId } = state;
    if (!playbackId || !surah || !ayah || audioPending) return;
    let current = true;
    const session = navigator.mediaSession;
    if (session) {
      if (typeof MediaMetadata !== 'undefined') session.metadata = new MediaMetadata({ title: surah.transliteration, album: `Ayah ${ayah}` });
      session.playbackState = playing ? 'playing' : 'paused';
      const handlers = { play: reader.resume, pause: reader.pause, stop: reader.stop, nexttrack: () => reader.adjacent(1), previoustrack: () => reader.adjacent(-1) };
      for (const [action, handler] of Object.entries(handlers)) {
        try { session.setActionHandler(action as MediaSessionAction, () => { if (current && reader.snapshot() === state) void handler(); }); } catch { /* Unsupported browser action. */ }
      }
    }
    notificationQueue = notificationQueue.then(async () => {
      const media = { playbackId, title: surah.transliteration, subtitle: `Ayah ${ayah}`, playing };
      if (current && reader.snapshot() === state) await updateQuranMediaNotification(media);
    }).catch(() => undefined);
    return () => {
      current = false;
      if (session) {
        session.metadata = null;
        session.playbackState = 'none';
        for (const action of ['play', 'pause', 'stop', 'nexttrack', 'previoustrack'] as const) {
          try { session.setActionHandler(action, null); } catch { /* Unsupported browser action. */ }
        }
      }
    };
  }, [reader, state]);
  return { reader, state };
}
