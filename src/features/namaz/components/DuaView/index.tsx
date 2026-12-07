'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BookOpen, Plus, Volume2 } from 'lucide-react';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import { CUSTOM_CATEGORY_ID, isDuaMarked, useDuaStore, type DuaItem } from '../../store/duaStore';
import { NAMAZ_STORAGE_KEYS } from '../../constants/storageKeys';
import PrayerDialog from '../PrayerDialog';
import PrayerToolHeader from '../PrayerToolHeader';
import DuaCard from './DuaCard';
import DuaCategoryList from './DuaCategoryList';
import { useDuaSpeech } from './useDuaSpeech';
import './dua.css';

const BLANK = { arabic: '', transliteration: '', translation: '', reference: '' };
const SPEECH_COPY = {
  unsupported: ['Text-to-speech is unavailable on this device.', 'এই ডিভাইসে লেখা থেকে শোনার সুবিধা নেই।'],
  'no-voices': ['No speech voices are available yet. Try again or check your device speech settings.', 'এখনো কোনো কণ্ঠ পাওয়া যাচ্ছে না। আবার চেষ্টা করুন বা ডিভাইসের স্পিচ সেটিংস দেখুন।'],
  'no-arabic': ['No Arabic speech voice is available on this device.', 'এই ডিভাইসে আরবি কণ্ঠ পাওয়া যাচ্ছে না।'],
  'no-translation': ['Arabic only. A matching voice for the translation is unavailable.', 'শুধু আরবি শোনা যাবে। অর্থের ভাষার জন্য উপযুক্ত কণ্ঠ নেই।'],
  blocked: ['Playback was blocked by the device. Tap Listen to try again.', 'ডিভাইস অডিও চালাতে দেয়নি। আবার শুনুন বোতাম চাপুন।'],
  failed: ['Arabic playback could not start. Check your device speech settings.', 'আরবি অডিও চালু হয়নি। ডিভাইসের স্পিচ সেটিংস দেখুন।'],
  'translation-failed': ['The Arabic played, but the translation could not be spoken.', 'আরবি শোনা গেছে, কিন্তু অর্থের অডিও চালানো যায়নি।'],
} as const;

type DuaDialog = { kind: 'add' } | { kind: 'remove'; dua: DuaItem };

export default function DuaView() {
  const bn = useSettingsStore((state) => state.language === 'bn');
  const t = (en: string, bangla: string) => bn ? bangla : en;
  const categories = useDuaStore((state) => state.categories);
  const read = useDuaStore((state) => state.read);
  const storageError = useDuaStore((state) => state.storageError);
  const addCustomDua = useDuaStore((state) => state.addCustomDua);
  const deleteCustomDua = useDuaStore((state) => state.deleteCustomDua);
  const toggleRead = useDuaStore((state) => state.toggleRead);
  const [loaded, setLoaded] = useState(false);
  const [activeCategoryId, setActiveCategoryId] = useState('');
  const [dialog, setDialog] = useState<DuaDialog | null>(null);
  const [draft, setDraft] = useState(BLANK);
  const [invalid, setInvalid] = useState<'arabic' | 'translation' | null>(null);
  const [status, setStatus] = useState('');
  const picker = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === NAMAZ_STORAGE_KEYS.dua) useDuaStore.persist.rehydrate();
    };
    useDuaStore.persist.rehydrate();
    setLoaded(true);
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const active = categories.find((category) => category.id === activeCategoryId) ?? categories[0];
  const { speech, listen, stop } = useDuaSpeech(active.duas, bn);
  const locked = !loaded || storageError === 'read';

  function select(id: string) {
    stop();
    setStatus('');
    setActiveCategoryId(id);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const arabic = draft.arabic.trim();
    const translation = draft.translation.trim();
    const issue = !arabic ? 'arabic' : !translation ? 'translation' : null;
    setInvalid(issue);
    if (issue) {
      event.currentTarget.querySelector<HTMLElement>(`#dua-${issue}`)?.focus();
      return;
    }
    if (!addCustomDua({ arabic, translation, transliteration: draft.transliteration.trim(), reference: draft.reference.trim() || undefined })) return;
    setActiveCategoryId(CUSTOM_CATEGORY_ID);
    setDialog(null);
    setStatus(t('Custom dua added.', 'নিজের দোয়া যোগ হয়েছে।'));
  }

  function update(field: keyof typeof BLANK, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
    if (invalid === field) setInvalid(null);
  }

  const addLabel = t('Add custom dua', 'নিজের দোয়া যোগ করুন');
  const removeLabel = t('Remove dua', 'দোয়া মুছুন');
  const errorText = storageError === 'read' ? t('Saved duas could not be read. No saved data was changed.', 'সংরক্ষিত দোয়া পড়া যায়নি। কোনো সংরক্ষিত তথ্য বদলায়নি।')
    : storageError === 'write' ? t('Could not save to this device. Your previous collection is unchanged.', 'এই ডিভাইসে সংরক্ষণ করা যায়নি। আগের সংগ্রহ বদলায়নি।')
    : storageError === 'changed' ? t('Saved duas changed elsewhere. Review the updated collection before trying again.', 'অন্য জায়গা থেকে সংরক্ষিত দোয়া বদলেছে। আবার চেষ্টা করার আগে নতুন সংগ্রহ দেখুন।')
    : storageError === 'invalid' ? t('Enter the Arabic text and its translation.', 'আরবি পাঠ ও তার অর্থ লিখুন।') : '';
  const alert = errorText && <p className="prayer-feedback" role="alert">{errorText}</p>;
  const cancel = <button id="dua-cancel" type="button" className="prayer-button" onClick={() => setDialog(null)}>{t('Cancel', 'বাতিল')}</button>;

  return <div className="prayer-stack dua-library">
    <PrayerToolHeader title={t('Duas & Zikr', 'দোয়া ও যিকির')} eyebrow={t('Devotional collection', 'দোয়ার সংকলন')}
      description={t('Read with meaning, or keep a personal collection of your own.', 'অর্থসহ পড়ুন, আর নিজের দোয়াগুলো এক জায়গায় রাখুন।')}
      icon={BookOpen} action={<button type="button" className="prayer-button" disabled={locked} onClick={() => {
        stop();
        setDraft(BLANK);
        setInvalid(null);
        setStatus('');
        setDialog({ kind: 'add' });
      }}><Plus size={17} aria-hidden="true" />{addLabel}</button>} />

    <DuaCategoryList active={active} categories={categories} readCount={active.duas.filter((dua) => isDuaMarked(read, dua.id)).length}
      picker={picker} bn={bn} onSelect={select} />
    {!dialog && alert}
    {status && <p className="prayer-feedback" role="status">{status}</p>}
    <p className="prayer-muted dua-speech-note"><Volume2 size={16} aria-hidden="true" />{t(
      'Listen uses your device’s text-to-speech voices, not a recorded recitation.', 'শুনুন বোতামটি ডিভাইসের কৃত্রিম কণ্ঠ ব্যবহার করে, রেকর্ড করা তিলাওয়াত নয়।',
    )}</p>

    <div className="prayer-stack dua-cards">
      {active.duas.map((dua, index) => <DuaCard key={dua.id} dua={dua} bn={bn} index={index + 1}
        isRead={isDuaMarked(read, dua.id)} locked={locked} playing={speech?.id === dua.id && speech.playing}
        speechNotice={speech?.id === dua.id && speech.notice ? SPEECH_COPY[speech.notice][bn ? 1 : 0] : undefined}
        onToggleRead={() => { setStatus(''); toggleRead(dua.id); }} onListen={() => listen(dua)}
        onDelete={dua.isCustom ? () => { stop(); setStatus(''); setDialog({ kind: 'remove', dua }); } : undefined} />)}
      {!active.duas.length && <p className="prayer-glass prayer-muted">{t('There are no duas in this category yet.', 'এই বিভাগে এখনো কোনো দোয়া নেই।')}</p>}
    </div>

    {dialog?.kind === 'add' && <PrayerDialog title={addLabel} description={t('Save the Arabic and its meaning together.', 'আরবি পাঠ ও অর্থ একসঙ্গে সংরক্ষণ করুন।')}
      className="dua-dialog" onDismiss={() => setDialog(null)} initialFocus="#dua-arabic"
      footer={<>{cancel}<button type="submit" form="dua-form" className="prayer-button prayer-primary" disabled={locked}>{t('Save dua', 'দোয়া সংরক্ষণ করুন')}</button></>}>
      <form id="dua-form" className="prayer-stack" onSubmit={submit} noValidate>
        <div className="dua-field">
          <label htmlFor="dua-arabic">{t('Arabic text', 'আরবি পাঠ')}</label>
          <textarea id="dua-arabic" className="prayer-field dua-arabic" rows={2} lang="ar" dir="rtl" value={draft.arabic} required
            aria-invalid={invalid === 'arabic'} aria-describedby={invalid === 'arabic' ? 'dua-field-error' : undefined}
            onChange={(event) => update('arabic', event.target.value)} />
        </div>
        <div className="dua-field">
          <label htmlFor="dua-transliteration">{t('Transliteration (optional)', 'উচ্চারণ (ঐচ্ছিক)')}</label>
          <input id="dua-transliteration" className="prayer-field" dir="auto" value={draft.transliteration} onChange={(event) => update('transliteration', event.target.value)} />
        </div>
        <div className="dua-field">
          <label htmlFor="dua-translation">{t('Translation', 'অর্থ')}</label>
          <textarea id="dua-translation" className="prayer-field" rows={2} dir="auto" value={draft.translation} required
            aria-invalid={invalid === 'translation'} aria-describedby={invalid === 'translation' ? 'dua-field-error' : undefined}
            onChange={(event) => update('translation', event.target.value)} />
        </div>
        <div className="dua-field">
          <label htmlFor="dua-reference">{t('Reference (optional)', 'সূত্র (ঐচ্ছিক)')}</label>
          <input id="dua-reference" className="prayer-field" dir="auto" value={draft.reference} onChange={(event) => update('reference', event.target.value)} />
        </div>
        {invalid && <p className="prayer-feedback" id="dua-field-error" role="alert">{invalid === 'arabic'
          ? t('Enter the Arabic text.', 'আরবি পাঠ লিখুন।') : t('Enter the translation.', 'অর্থ লিখুন।')}</p>}
        {alert}
      </form>
    </PrayerDialog>}

    {dialog?.kind === 'remove' && <PrayerDialog variant="alert" title={t('Remove this dua?', 'এই দোয়া মুছবেন?')}
      description={t('This removes the custom entry and its reading status from your collection.', 'নিজের এই দোয়া ও পড়ার চিহ্ন সংগ্রহ থেকে মুছে যাবে।')}
      className="dua-dialog" onDismiss={() => setDialog(null)} initialFocus="#dua-cancel"
      footer={<>{cancel}<button type="button" className="prayer-button prayer-primary" disabled={locked} onClick={() => {
        if (!deleteCustomDua(dialog.dua.id, dialog.dua)) return;
        setDialog(null);
        setStatus(t('Custom dua removed.', 'নিজের দোয়া মুছে ফেলা হয়েছে।'));
        requestAnimationFrame(() => picker.current?.focus());
      }}>{removeLabel}</button></>}>
      <div className="prayer-inset dua-remove-preview">
        <p className="dua-arabic" dir="rtl" lang="ar" translate="no">{dialog.dua.arabic}</p>
        {dialog.dua.transliteration && <p className="prayer-muted" dir="auto">{dialog.dua.transliteration}</p>}
        {dialog.dua.reference && <p className="prayer-muted">{t('Source:', 'সূত্র:')} <bdi>{dialog.dua.reference}</bdi></p>}
      </div>
      {alert}
    </PrayerDialog>}
  </div>;
}
