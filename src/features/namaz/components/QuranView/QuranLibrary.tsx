import { useId, useState } from 'react';
import { ArrowUpRight, BookOpen, Bookmark, ChevronRight, Play, Search, X } from 'lucide-react';
import { useHaptics } from '@/hooks/useHaptics';
import { SURAHS, type SurahMeta } from '../../data/surahs';
import { useQuranStore, type QuranPosition } from '../../store/quranStore';
import PrayerToolHeader from '../PrayerToolHeader';
import { quranCopy, quranNumber, type Language } from './copy';

const openingSurah = SURAHS[0];

function searchKey(value: string) {
  return value.normalize('NFC').toLowerCase()
    .replace(/[\u0660-\u0669]/g, digit => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u09e6-\u09ef]/g, digit => String(digit.charCodeAt(0) - 0x09e6))
    .replace(/[\s'’\-\u0610-\u061a\u064b-\u065f\u0670]+/g, '');
}

function validAyah(surah: SurahMeta, ayah: number) {
  return Number.isInteger(ayah) && ayah >= 1 && ayah <= surah.verses;
}

type OpenSurah = (surah: SurahMeta, ayah: number, autoplay: boolean, opener: HTMLButtonElement) => void;

export default function QuranLibrary({ language, onOpen }: { language: Language; onOpen: OpenSurah }) {
  const [query, setQuery] = useState('');
  const [showBookmarks, setShowBookmarks] = useState(false);
  const lastRead = useQuranStore(s => s.lastRead);
  const bookmarks = useQuranStore(s => s.bookmarks);
  const savedSurahs = useQuranStore(s => s.savedSurahs);
  const toggleBookmark = useQuranStore(s => s.toggleBookmark);
  const toggleSurahBookmark = useQuranStore(s => s.toggleSurahBookmark);
  const haptics = useHaptics();
  const copy = quranCopy[language];
  const number = quranNumber[language];
  const searchId = useId();
  const search = searchKey(query);
  const resumeSurah = lastRead && SURAHS.find(surah => surah.number === lastRead.surah && validAyah(surah, lastRead.ayah));
  const filteredSurahs = !search ? SURAHS : SURAHS.filter(surah => /^\d+$/.test(search)
    ? surah.number === Number(search)
    : [surah.transliteration, surah.banglaMeaning, surah.arabicName].some(value => searchKey(value).includes(search)));

  function savedItem({ surah: surahNumber, ayah }: QuranPosition, wholeSurah = false) {
    const surah = SURAHS.find(item => item.number === surahNumber);
    const valid = surah && validAyah(surah, ayah);
    const id = `${searchId}-${surahNumber}-${wholeSurah ? 'surah' : ayah}`;
    return <li key={id} className="prayer-inset qv-saved-item">
      <div id={id} className="qv-saved-copy">
        <strong>{surah?.transliteration ?? `${copy.surahs} ${number(surahNumber)}`}</strong>
        <p className="prayer-muted">{wholeSurah ? (surah && <span lang="bn">{surah.banglaMeaning}</span>) : `${copy.ayah} ${number(ayah)}`}</p>
        {!valid && <p className="prayer-muted">{copy.invalidBookmark}</p>}
      </div>
      <div className="qv-actions">
        <button type="button" className="prayer-button" disabled={!valid} aria-describedby={id}
          onClick={event => { if (valid) onOpen(surah, ayah, false, event.currentTarget); }}>
          <BookOpen size={16} aria-hidden="true" />{copy.read}
        </button>
        <button type="button" className="prayer-button" disabled={!valid} aria-describedby={id}
          onClick={event => { if (valid) onOpen(surah, ayah, true, event.currentTarget); }}>
          <Play size={16} aria-hidden="true" />{copy.play}
        </button>
        <button type="button" className="prayer-button prayer-icon-button" aria-describedby={id}
          aria-label={wholeSurah ? copy.removeSurah : copy.removeBookmark} title={wholeSurah ? copy.removeSurah : copy.removeBookmark}
          onClick={event => {
            event.currentTarget.closest('section')?.querySelector('h2')?.focus({ preventScroll: true });
            haptics.select();
            if (wholeSurah) toggleSurahBookmark(surahNumber);
            else toggleBookmark({ surah: surahNumber, ayah });
          }}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </li>;
  }

  return <div className="prayer-stack qv-library">
    <div className="qv-library-lead">
      <PrayerToolHeader title={copy.title} eyebrow={copy.eyebrow} description={copy.description} icon={BookOpen} />
      <section className="prayer-glass qv-resume" aria-labelledby="quran-resume-title">
        <div className="qv-resume-copy">
          {resumeSurah && lastRead && <p className="qv-overline">{copy.lastRead}</p>}
          <h2 className="prayer-title" id="quran-resume-title">{resumeSurah ? resumeSurah.transliteration : copy.firstRead}</h2>
          {resumeSurah && lastRead && <p className="prayer-muted">{copy.position(number(lastRead.ayah), number(resumeSurah.verses))}</p>}
          <button type="button" className="prayer-button prayer-primary qv-resume-button"
            onClick={event => onOpen(resumeSurah || openingSurah, resumeSurah && lastRead ? lastRead.ayah : 1, false, event.currentTarget)}>
            {resumeSurah ? copy.continue : copy.start}<ArrowUpRight size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="qv-bookplate" aria-hidden="true">
          <BookOpen size={24} strokeWidth={1.35} />
          <span lang="ar" dir="rtl" className="qv-arabic">{(resumeSurah || openingSurah).arabicName}</span>
        </div>
      </section>
    </div>

    <div className="prayer-segment qv-library-segment" role="group" aria-label={copy.eyebrow}>
      <button type="button" aria-pressed={!showBookmarks} onClick={() => { haptics.tap(); setShowBookmarks(false); }}>
        <BookOpen size={16} aria-hidden="true" />{copy.surahs}<span className="qv-count" aria-hidden="true">{number(SURAHS.length)}</span>
      </button>
      <button type="button" aria-pressed={showBookmarks} onClick={() => { haptics.tap(); setShowBookmarks(true); }}>
        <Bookmark size={16} aria-hidden="true" />{copy.bookmarks}<span className="qv-count" aria-hidden="true">{number(bookmarks.length + savedSurahs.length)}</span>
      </button>
    </div>

    {showBookmarks ? <div className="qv-bookmark-groups">
      <section className="prayer-glass qv-saved-group" aria-labelledby="quran-saved-surahs">
        <h2 id="quran-saved-surahs" className="prayer-title" tabIndex={-1}>{copy.savedSurahs}</h2>
        {savedSurahs.length ? <ul>{savedSurahs.map(surah => savedItem({ surah, ayah: 1 }, true))}</ul> : <p className="prayer-muted">{copy.noSavedSurahs}</p>}
      </section>
      <section className="prayer-glass qv-saved-group" aria-labelledby="quran-saved-ayahs">
        <h2 id="quran-saved-ayahs" className="prayer-title" tabIndex={-1}>{copy.savedAyahs}</h2>
        {bookmarks.length ? <ul>{bookmarks.map(bookmark => savedItem(bookmark))}</ul> : <p className="prayer-muted">{copy.noSavedAyahs}</p>}
      </section>
    </div> : <section className="prayer-glass qv-catalog" aria-labelledby="quran-catalog-title">
      <div className="qv-catalog-head">
        <h2 className="prayer-title" id="quran-catalog-title">{copy.allSurahs}</h2>
        <div className="qv-search">
          <label htmlFor={searchId} className="sr-only">{copy.search}</label>
          <Search size={17} aria-hidden="true" />
          <input type="search" className="prayer-field" id={searchId} value={query}
            onChange={event => setQuery(event.target.value)} placeholder={copy.searchHint} />
          {query && <button type="button" aria-label={copy.clear} title={copy.clear} onClick={event => {
            setQuery('');
            event.currentTarget.parentElement?.querySelector('input')?.focus({ preventScroll: true });
          }}><X size={16} aria-hidden="true" /></button>}
        </div>
      </div>
      <p className="prayer-muted qv-offline">{copy.offline}</p>
      {filteredSurahs.length ? <ul className="qv-index">
        {filteredSurahs.map(surah => {
          const saved = savedSurahs.includes(surah.number);
          return <li key={surah.number} className="prayer-inset qv-chapter">
            <button type="button" className="qv-chapter-read" aria-label={`${copy.read} ${surah.transliteration}`}
              onClick={event => onOpen(surah, 1, false, event.currentTarget)}>
              <span className="qv-number">{number(surah.number)}</span>
              <span className="qv-chapter-copy"><strong>{surah.transliteration}</strong><span lang="bn">{surah.banglaMeaning}</span></span>
              <span className="qv-arabic" lang="ar" dir="rtl">{surah.arabicName}</span>
              <ChevronRight size={15} aria-hidden="true" />
            </button>
            <div className="qv-chapter-meta">
              <small>{surah.revelation === 'Makkah' ? copy.makkah : copy.madinah} &middot; {number(surah.verses)} {copy.ayahs}</small>
              <div className="qv-actions">
                <button type="button" className="prayer-button prayer-icon-button" aria-label={`${copy.play} ${surah.transliteration}`}
                  title={`${copy.play} ${surah.transliteration}`} onClick={event => onOpen(surah, 1, true, event.currentTarget)}>
                  <Play size={16} aria-hidden="true" />
                </button>
                <button type="button" className="prayer-button prayer-icon-button" aria-pressed={saved}
                  aria-label={`${copy.saveSurah}: ${surah.transliteration}`} title={`${copy.saveSurah}: ${surah.transliteration}`}
                  onClick={() => { haptics.select(); toggleSurahBookmark(surah.number); }}>
                  <Bookmark size={16} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
                </button>
              </div>
            </div>
          </li>;
        })}
      </ul> : <p className="prayer-feedback" role="status">{copy.noResults}</p>}
    </section>}
  </div>;
}
