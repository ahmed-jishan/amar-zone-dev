import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, Bookmark, ChevronsRight, Headphones, Loader2, Pause, Play, SkipBack, SkipForward, SlidersHorizontal, Square } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useHaptics } from '@/hooks/useHaptics';
import { SURAHS } from '../../data/surahs';
import type { QuranReader } from '../../services/quranPlayerService';
import { usePrefsStore } from '../../store/prefsStore';
import { useQuranStore, type ReadingTheme } from '../../store/quranStore';
import PrayerDialog from '../PrayerDialog';
import { quranCopy, quranNumber, reciterNames, themeLabels, type Language } from './copy';

type ReaderState = ReturnType<QuranReader['snapshot']>;
type ChapterState = ReaderState & { surah: NonNullable<ReaderState['surah']>; entry: NonNullable<ReaderState['entry']> };

function saveReadingPosition(surah: number, ayah: number) {
  const { lastRead, setLastRead } = useQuranStore.getState();
  if (lastRead?.surah !== surah || lastRead.ayah !== ayah) setLastRead({ surah, ayah });
}

export default function QuranReading({ reader, state, language, onBack }: {
  reader: QuranReader;
  state: ChapterState;
  language: Language;
  onBack: () => void;
}) {
  const { surah, entry, ayahs, loading, error, audioAyah, audioPending, audioError, playing } = state;
  const copy = quranCopy[language];
  const number = quranNumber[language];
  const haptics = useHaptics();
  const reciter = usePrefsStore(s => s.quranReciter);
  const {
    bookmarks, toggleBookmark, readingTheme, setReadingTheme, readingMode, setReadingMode,
    autoScroll, setAutoScroll, showTranslation, setShowTranslation, showPronunciation, setShowPronunciation,
  } = useQuranStore(useShallow(s => ({
    bookmarks: s.bookmarks, toggleBookmark: s.toggleBookmark, readingTheme: s.readingTheme, setReadingTheme: s.setReadingTheme,
    readingMode: s.readingMode, setReadingMode: s.setReadingMode, autoScroll: s.autoScroll, setAutoScroll: s.setAutoScroll,
    showTranslation: s.showTranslation, setShowTranslation: s.setShowTranslation,
    showPronunciation: s.showPronunciation, setShowPronunciation: s.setShowPronunciation,
  })));
  const [showOptions, setShowOptions] = useState(false);
  const [progress, setProgress] = useState(0);
  const toolbar = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const optionsButton = useRef<HTMLButtonElement>(null);
  const ayahList = useRef<HTMLOListElement>(null);
  const transport = useRef<HTMLDivElement>(null);
  const moveToAyah = useRef<(ayah: number) => void>();
  const followAyah = autoScroll && !showOptions && playing ? audioAyah : null;

  useLayoutEffect(() => {
    toolbar.current?.closest('.shell-content')?.scrollTo({ top: 0, behavior: 'instant' });
    title.current?.focus({ preventScroll: true });
    setProgress(0);
  }, [entry]);

  useLayoutEffect(() => {
    const list = ayahList.current;
    const scroller = list?.closest<HTMLElement>('.shell-content');
    const bar = toolbar.current;
    const first = list?.firstElementChild;
    const last = list?.lastElementChild;
    if (!list || !scroller || !bar || !first || !last) return;
    let lastTop = scroller.scrollTop;

    const measure = (manual: boolean) => {
      const port = scroller.getBoundingClientRect();
      const padding = getComputedStyle(scroller);
      const sticky = getComputedStyle(bar).position === 'sticky';
      const top = Math.max(port.top + (parseFloat(padding.scrollPaddingBlockStart) || 0), sticky ? bar.getBoundingClientRect().bottom + 8 : port.top);
      const portEnd = port.bottom - (parseFloat(padding.scrollPaddingBlockEnd) || 0);
      const end = Math.min(portEnd, transport.current?.getBoundingClientRect().top ?? portEnd);
      const start = first.getBoundingClientRect().top;
      const finish = last.getBoundingClientRect().bottom;
      const ratio = scroller.scrollTop > 0 && finish > start ? (end - start) / (finish - start) : 0;
      setProgress(Math.round(Math.min(1, Math.max(0, ratio)) * 100));
      if (manual && end > start && end > top) {
        // Pick the ayah at the first unobstructed line, not the current audio track.
        let low = 0;
        let high = list.children.length - 1;
        if (finish <= end && scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 2) low = high;
        while (low < high) {
          const mid = (low + high) >>> 1;
          if (list.children[mid].getBoundingClientRect().bottom <= top + 8) low = mid + 1;
          else high = mid;
        }
        saveReadingPosition(surah.number, ayahs[low].numberInSurah);
      }
      return top;
    };

    moveToAyah.current = ayah => {
      const target = list.children.item(ayah - 1);
      if (!target) return;
      const top = measure(false);
      scroller.scrollTo({ top: scroller.scrollTop + target.getBoundingClientRect().top - top, behavior: 'instant' });
      // Automatic alignment (Read/Resume or opted-in audio follow) is not a manual scroll.
      lastTop = scroller.scrollTop;
      measure(false);
    };
    if (!entry.autoplay && ayahs[entry.ayah - 1]?.numberInSurah === entry.ayah) {
      if (entry.ayah > 1) moveToAyah.current(entry.ayah);
      saveReadingPosition(surah.number, entry.ayah);
    }
    measure(false);
    const onScroll = () => {
      const manual = Math.abs(scroller.scrollTop - lastTop) >= 1;
      lastTop = scroller.scrollTop;
      measure(manual);
    };
    const resize = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => measure(false)) : undefined;
    resize?.observe(list);
    resize?.observe(scroller);
    resize?.observe(bar);
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      moveToAyah.current = undefined;
      resize?.disconnect();
      scroller.removeEventListener('scroll', onScroll);
    };
  }, [surah.number, entry, ayahs]);

  useLayoutEffect(() => {
    if (followAyah !== null) moveToAyah.current?.(followAyah);
  }, [followAyah]);

  const settings = [
    { label: copy.calm, checked: readingMode, set: setReadingMode },
    { label: copy.showTranslation, checked: showTranslation, set: setShowTranslation },
    { label: copy.showPronunciation, checked: showPronunciation, set: setShowPronunciation },
    { label: copy.follow, checked: autoScroll, set: setAutoScroll, hint: copy.followHint },
  ];

  function play(ayah: number) {
    haptics.impact();
    void reader.play(ayah);
  }

  const starting = audioPending && !playing;
  const playLabel = audioError ? copy.retryAudio : starting ? copy.starting : playing ? copy.pauseAudio : copy.resumeAudio;
  const playbackStatus = audioError ? copy.failed : starting ? copy.starting : playing ? copy.playing : copy.paused;

  return <div className="qv-reader prayer-stack" lang={language} data-reading-theme={readingTheme} data-calm={readingMode || undefined}>
    <header ref={toolbar} className="prayer-glass qz-reading-toolbar qv-toolbar">
      <div className="qv-toolbar-main">
        <button type="button" data-prayer-back onClick={onBack} className="prayer-button prayer-icon-button" aria-label={copy.back} title={copy.back}>
          <ArrowLeft size={19} aria-hidden="true" />
        </button>
        <div className="qv-title-block">
          <h1 ref={title} tabIndex={-1}>{surah.transliteration}</h1>
          <p className="qv-arabic" lang="ar" dir="rtl">{surah.arabicName}</p>
        </div>
        <button type="button" ref={optionsButton} className="prayer-button prayer-icon-button" aria-label={copy.options} title={copy.options}
          aria-haspopup="dialog" aria-expanded={showOptions} aria-controls={showOptions ? 'quran-reading-options' : undefined}
          onClick={() => { haptics.tap(); setShowOptions(true); }}>
          <SlidersHorizontal size={18} aria-hidden="true" />
        </button>
      </div>
      <div className="qv-toolbar-meta">
        <p className="prayer-muted"><span lang="bn">{surah.banglaMeaning}</span> &middot; {number(surah.verses)} {copy.ayahs} &middot; {surah.revelation === 'Makkah' ? copy.makkah : copy.madinah}</p>
        {ayahs.length > 0 && <span className="qz-progress-pill" role="progressbar" aria-label={copy.progress} aria-valuenow={progress}>
          {number(progress)}%
        </span>}
      </div>
    </header>

    {loading && <p className="prayer-feedback" role="status">{copy.loading}</p>}
    {error && <div className="prayer-feedback qv-load-error">
      <p role="status">{copy.loadError}</p>
      <button type="button" className="prayer-button" onClick={() => void reader.select(surah, entry.ayah, entry.autoplay)}>{copy.retry}</button>
    </div>}
    {ayahs.length > 0 && <>
      {surah.number !== 1 && surah.number !== 9 && <p className="qv-bismillah qv-arabic" lang="ar" dir="rtl">﷽</p>}
      <ol ref={ayahList} className="qv-ayahs">
        {ayahs.map(ayah => {
          const n = ayah.numberInSurah;
          const saved = bookmarks.some(bookmark => bookmark.surah === surah.number && bookmark.ayah === n);
          const isPlaying = playing && audioAyah === n;
          const isStarting = starting && audioAyah === n;
          const versePlayLabel = isStarting ? copy.starting : `${isPlaying ? copy.pauseAyah : copy.playAyah} ${number(n)}`;
          return <li key={ayah.number} data-quran-ayah={n} data-audio={audioAyah === n && !audioError || undefined} className="qv-ayah">
            <div className="qv-ayah-head">
              <span className="qv-number">{copy.ayah} {number(n)}</span>
              <div className="qv-actions">
                <button type="button" className="prayer-button prayer-icon-button" aria-label={`${copy.bookmarkAyah} ${number(n)}`}
                  title={`${copy.bookmarkAyah} ${number(n)}`} aria-pressed={saved}
                  onClick={() => { haptics.select(); toggleBookmark({ surah: surah.number, ayah: n }); }}>
                  <Bookmark size={17} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
                </button>
                <button type="button" className="prayer-button prayer-icon-button" disabled={isStarting} aria-label={versePlayLabel}
                  title={versePlayLabel} onClick={() => play(n)}>
                  {isStarting ? <Loader2 size={17} aria-hidden="true" /> : isPlaying ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}
                </button>
              </div>
            </div>
            <p className="qv-verse qv-arabic" lang="ar" dir="rtl">{ayah.arabic}</p>
            {showTranslation && <div className="qv-translation">
              <p className="qv-overline">{copy.translation}</p><p lang="bn" dir="ltr">{ayah.bangla}</p>
            </div>}
            {showPronunciation && ayah.pronunciation && <div className="prayer-inset qv-pronunciation">
              <p className="qv-overline">{copy.pronunciation}</p><p lang="bn" dir="ltr">{ayah.pronunciation}</p>
            </div>}
          </li>;
        })}
      </ol>
    </>}

    {audioAyah !== null && <div ref={transport} className="prayer-glass qv-transport" role="group" aria-label={copy.recitation}>
      <div className="qv-track">
        <Headphones size={16} aria-hidden="true" />
        <div><strong>{surah.transliteration} &middot; {copy.position(number(audioAyah), number(surah.verses))}</strong>
          <p role="status">{audioError ? copy.audioError : `${playbackStatus} · ${reciterNames[reciter]?.[language]}`}</p></div>
      </div>
      <div className="qv-actions qv-transport-actions">
        <button type="button" className="prayer-button prayer-icon-button" aria-label={copy.previous} title={copy.previous}
          disabled={surah.number === 1 && audioAyah === 1} onClick={() => reader.adjacent(-1)}><SkipBack size={17} aria-hidden="true" /></button>
        <button type="button" className={`prayer-button prayer-primary${audioError ? '' : ' prayer-icon-button'}`}
          disabled={starting} aria-label={playLabel} title={playLabel} onClick={() => { haptics.impact(); reader.toggle(); }}>
          {starting ? <Loader2 size={17} aria-hidden="true" /> : playing ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}
          {audioError && playLabel}
        </button>
        <button type="button" className="prayer-button prayer-icon-button" aria-label={copy.next} title={copy.next}
          disabled={surah.number === SURAHS.length && audioAyah === surah.verses} onClick={() => reader.adjacent(1)}><SkipForward size={17} aria-hidden="true" /></button>
        <button type="button" className="prayer-button qv-next-surah" disabled={surah.number === SURAHS.length}
          onClick={() => { haptics.tap(); reader.nextSurah(); }}>{copy.nextSurah}<ChevronsRight size={17} aria-hidden="true" /></button>
        <button type="button" className="prayer-button prayer-icon-button" aria-label={copy.stopAudio} title={copy.stopAudio}
          onClick={() => { reader.stop(); optionsButton.current?.focus({ preventScroll: true }); }}><Square size={15} aria-hidden="true" /></button>
      </div>
    </div>}

    {showOptions && <PrayerDialog id="quran-reading-options" title={copy.options} description={copy.optionsIntro} onDismiss={() => setShowOptions(false)}
      footer={<button type="button" className="prayer-button prayer-primary" onClick={() => setShowOptions(false)}>{copy.done}</button>}>
      <div className="prayer-stack qv-options">
        <fieldset>
          <legend className="prayer-title">{copy.theme}</legend>
          <div className="qv-theme-options">
            {(Object.keys(themeLabels) as ReadingTheme[]).map(theme => <label className="prayer-inset qv-theme-choice" key={theme}>
              <input type="radio" name="quran-reading-theme" value={theme} checked={readingTheme === theme}
                onChange={() => { haptics.select(); setReadingTheme(theme); }} />
              <span className="qv-swatch" data-swatch={theme} aria-hidden="true" />{themeLabels[theme][language]}
            </label>)}
          </div>
        </fieldset>
        <div className="prayer-stack qv-pref-options">
          {settings.map(setting => <label className="prayer-inset qv-choice" key={setting.label}>
            <input type="checkbox" checked={setting.checked} aria-label={setting.label}
              aria-describedby={setting.hint ? 'quran-follow-hint' : undefined}
              onChange={event => { haptics.select(); setting.set(event.target.checked); }} />
            <span>{setting.label}{setting.hint && <small className="prayer-muted" id="quran-follow-hint">{setting.hint}</small>}</span>
          </label>)}
        </div>
      </div>
    </PrayerDialog>}
  </div>;
}
