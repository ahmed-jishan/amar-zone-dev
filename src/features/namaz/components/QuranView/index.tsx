'use client';

import { useLayoutEffect, useRef } from 'react';
import { useHaptics } from '@/hooks/useHaptics';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import type { SurahMeta } from '../../data/surahs';
import { useQuranPlayer } from '../../hooks/useQuranPlayer';
import QuranLibrary from './QuranLibrary';
import QuranReading from './QuranReading';
import './quran.css';

export default function QuranView() {
  const language = useSettingsStore(s => s.language === 'bn' ? 'bn' : 'en');
  const haptics = useHaptics();
  const { reader, state } = useQuranPlayer();
  const library = useRef<HTMLDivElement>(null);
  const exit = useRef<{ opener: HTMLButtonElement; top: number } | null>(null);
  const reading = Boolean(state.surah);

  useLayoutEffect(() => {
    if (reading || !exit.current) return;
    const { opener, top } = exit.current;
    exit.current = null;
    library.current?.closest('.shell-content')?.scrollTo({ top, behavior: 'instant' });
    (opener.isConnected ? opener : library.current)?.focus({ preventScroll: true });
  }, [reading]);

  function open(surah: SurahMeta, ayah: number, autoplay: boolean, opener: HTMLButtonElement) {
    if (autoplay) haptics.impact();
    else haptics.tap();
    exit.current = { opener, top: opener.closest('.shell-content')?.scrollTop ?? 0 };
    void reader.select(surah, ayah, autoplay);
  }

  return <>
    <div ref={library} tabIndex={-1} hidden={reading} lang={language}>
      <QuranLibrary language={language} onOpen={open} />
    </div>
    {state.surah && state.entry && <QuranReading key={state.surah.number}
      reader={reader} state={{ ...state, surah: state.surah, entry: state.entry }} language={language}
      onBack={() => { haptics.tap(); reader.close(); }} />}
  </>;
}
