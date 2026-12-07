'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Capacitor } from '@capacitor/core';
import { CircleDot, Plus } from 'lucide-react';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import { triggerHaptic } from '@/lib/native/haptics';
import PrayerDialog from '../PrayerDialog';
import PrayerToolHeader from '../PrayerToolHeader';
import DigitalTasbih from './DigitalTasbih';
import ZikrPresets from './ZikrPresets';
import {
  COUNTER_KEY, LEGACY_COUNTER_KEY, formatCount, isCustomZikr, parseTarget, readCounters, saveCounters,
  validCount, validTarget, zikrText, type CounterError, type CounterSnapshot, type ZikrItem,
} from './counterStorage';
import './tasbih.css';

const BLANK = { arabic: '', transliteration: '', bangla: '', target: '33' };

type CounterDialog = { kind: 'add' }
  | { kind: 'target' | 'reset' | 'remove'; item: ZikrItem; source: CounterSnapshot }
  | { kind: 'reset-all'; source: CounterSnapshot };

export default function TasbihView() {
  const bn = useSettingsStore((state) => state.language === 'bn');
  const t = (en: string, bangla: string) => bn ? bangla : en;
  const [snapshot, setSnapshot] = useState<CounterSnapshot | null>(null);
  const source = useRef<CounterSnapshot | null>(null);
  const [activeId, setActiveId] = useState('');
  const [dialog, setDialog] = useState<CounterDialog | null>(null);
  const [draft, setDraft] = useState(BLANK);
  const [invalid, setInvalid] = useState<'arabic' | 'target' | null>(null);
  const [error, setError] = useState<CounterError | null>(null);
  const [status, setStatus] = useState('');
  const [vibration, setVibration] = useState(false);
  const picker = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    const refresh = () => {
      const next = readCounters();
      source.current = next;
      if (next) setSnapshot(next);
      setError(next ? null : 'read');
      setStatus('');
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === COUNTER_KEY || event.key === LEGACY_COUNTER_KEY) refresh();
    };
    refresh();
    window.addEventListener('storage', onStorage);
    window.addEventListener('selfsync:data-refreshed', refresh);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('selfsync:data-refreshed', refresh);
    };
  }, []);

  const items = snapshot?.items ?? [];
  const active = items.find((item) => item.id === activeId) ?? items.find((item) => item.id === snapshot?.activeId) ?? items[0];
  const locked = !snapshot || error === 'read';

  function commit(expected: CounterSnapshot, nextItems: ZikrItem[]) {
    const next = saveCounters(expected, nextItems);
    setStatus('');
    if (typeof next === 'string') {
      if (next === 'changed') {
        const fresh = readCounters();
        source.current = fresh;
        if (fresh) setSnapshot(fresh);
        setError(fresh ? 'changed' : 'read');
      } else {
        if (next === 'read') source.current = null;
        setError(next);
      }
      return false;
    }
    source.current = next;
    setSnapshot(next);
    setError(null);
    return true;
  }

  function select(id: string) {
    setActiveId(id);
    setStatus('');
  }

  function changeCount(delta: 1 | -1) {
    const current = source.current;
    const item = current?.items.find((row) => row.id === active?.id);
    if (!current || !item || !validCount(item.count)) return;
    if (delta === 1 && (!validTarget(item.target) || item.count >= item.target)) return;
    if (delta === -1 && item.count === 0) return;
    const count = item.count + delta;
    if (commit(current, current.items.map((row) => row.id === item.id ? { ...row, count } : row)) && vibration) {
      const reached = delta === 1 && count === item.target;
      if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Haptics')) void triggerHaptic(reached ? 'success' : 'light');
      else navigator.vibrate?.(reached ? [28, 45, 28] : 12);
    }
  }

  function open(next: CounterDialog) {
    setInvalid(null);
    setStatus('');
    setError(null);
    setDraft(next.kind === 'target' ? { ...BLANK, target: String(next.item.target) } : BLANK);
    setDialog(next);
  }

  function openActive(kind: 'reset' | 'target' | 'remove') {
    const current = source.current;
    const item = current?.items.find((row) => row.id === active?.id);
    if (!current || !item || (kind === 'reset' && item.count === 0) || (kind === 'remove' && !isCustomZikr(item))) return;
    open({ kind, item, source: current });
  }

  function updateDraft(field: keyof typeof BLANK, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
    if (invalid === field) setInvalid(null);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (dialog?.kind !== 'add' && dialog?.kind !== 'target') return;
    const arabic = draft.arabic.trim();
    const target = parseTarget(draft.target);
    const issue = dialog.kind === 'add' && !arabic ? 'arabic' : target === null ? 'target' : null;
    setInvalid(issue);
    if (issue) event.currentTarget.querySelector<HTMLElement>(`#tasbih-${issue}`)?.focus();
    if (issue || target === null) return;

    const current = dialog.kind === 'target' ? dialog.source : source.current;
    if (!current) return;
    if (dialog.kind === 'target') {
      const id = dialog.item.id;
      if (!commit(current, current.items.map((row) => row.id === id ? { ...row, target } : row))) return;
      setStatus(t('Target updated. Your count was kept.', 'লক্ষ্য বদলেছে। আগের গণনা রাখা হয়েছে।'));
    } else {
      const id = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const row = { id, arabic, transliteration: draft.transliteration.trim(), bangla: draft.bangla.trim(), count: 0, target, isCustom: true };
      if (!commit(current, [...current.items, row])) return;
      setActiveId(id);
      setStatus(t('Custom zikr added.', 'নিজের যিকির যোগ হয়েছে।'));
    }
    setDialog(null);
  }

  function confirm() {
    if (!dialog || dialog.kind === 'add' || dialog.kind === 'target') return;
    const current = dialog.source;
    if (dialog.kind === 'remove') {
      if (!commit(current, current.items.filter((row) => row.id !== dialog.item.id))) return;
      setStatus(t('Custom zikr removed.', 'নিজের যিকির মুছে ফেলা হয়েছে।'));
      requestAnimationFrame(() => picker.current?.focus({ preventScroll: true }));
    } else {
      const id = dialog.kind === 'reset' ? dialog.item.id : null;
      if (!commit(current, current.items.map((row) => (id === null || row.id === id) && row.count !== 0 ? { ...row, count: 0 } : row))) return;
      setStatus(id === null ? t('All counts reset.', 'সব গণনা রিসেট হয়েছে।') : t('Count reset.', 'গণনা রিসেট হয়েছে।'));
    }
    setDialog(null);
  }

  const addLabel = t('Add custom zikr', 'নিজের যিকির যোগ করুন');
  const resetAllLabel = t('Reset all counts', 'সব গণনা রিসেট');
  const errorText = error === 'read' ? t('Saved counters could not be read. No saved data was changed.', 'সংরক্ষিত গণনা পড়া যায়নি। কোনো সংরক্ষিত তথ্য বদলায়নি।')
    : error === 'write' ? t('Could not save to this device. Your previous counts are unchanged.', 'এই ডিভাইসে সংরক্ষণ করা যায়নি। আগের গণনা বদলায়নি।')
    : error === 'changed' ? t('Saved counters changed elsewhere. Review the updated counters before trying again.', 'অন্য জায়গা থেকে সংরক্ষিত গণনা বদলেছে। আবার চেষ্টা করার আগে নতুন গণনা দেখুন।') : '';
  const cancel = <button id="tasbih-cancel" type="button" className="prayer-button" onClick={() => setDialog(null)}>{t('Cancel', 'বাতিল')}</button>;
  const isEditor = dialog?.kind === 'add' || dialog?.kind === 'target';
  const dialogItem = dialog && 'item' in dialog ? zikrText(dialog.item, bn) : null;
  const preview = dialogItem && (dialogItem.arabic || dialogItem.name);

  return <div className="prayer-stack tasbih-tool">
    <PrayerToolHeader title={t('Digital Tasbih', 'ডিজিটাল তাসবিহ')} eyebrow={t('Daily remembrance', 'প্রতিদিনের স্মরণ')}
      description={t('Count at your own pace. Each zikr keeps its own progress.', 'নিজের গতিতে গুনুন। প্রতিটি যিকিরের গণনা আলাদা থাকে।')}
      icon={CircleDot} action={<button type="button" className="prayer-button" disabled={locked} onClick={() => open({ kind: 'add' })}>
        <Plus size={17} aria-hidden="true" />{addLabel}
      </button>} />

    {!active && errorText && <p className="prayer-feedback" role="alert">{errorText}</p>}
    {!snapshot && !error && <p className="prayer-feedback" role="status">{t('Opening saved counters...', 'সংরক্ষিত গণনা খোলা হচ্ছে...')}</p>}

    {active && <div className="tasbih-layout">
      <section className="prayer-glass prayer-stack tasbih-console" aria-label={t('Active counter', 'সক্রিয় গণনা')}>
        <div className="tasbih-field">
          <label htmlFor="tasbih-picker">{t('Choose zikr', 'যিকির বাছুন')}</label>
          <select id="tasbih-picker" ref={picker} className="prayer-field" value={active.id} onChange={(event) => select(event.target.value)}>
            {items.map((item) => <option key={item.id} value={item.id}>{zikrText(item, bn).name}</option>)}
          </select>
        </div>
        <DigitalTasbih zikr={active} bn={bn} locked={locked} vibration={vibration} onIncrement={() => changeCount(1)} onDecrement={() => changeCount(-1)}
          onReset={() => openActive('reset')} onTarget={() => openActive('target')} onRemove={() => openActive('remove')}
          onVibration={() => {
            if (vibration || typeof navigator.vibrate === 'function' || (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Haptics'))) {
              setStatus('');
              setVibration(!vibration);
            } else {
              setStatus(t('Vibration is unavailable on this device.', 'এই ডিভাইসে কম্পন ব্যবহার করা যাচ্ছে না।'));
            }
          }} />
        {!dialog && errorText && <p className="prayer-feedback" role="alert">{errorText}</p>}
        {status && <p className="prayer-feedback" role="status">{status}</p>}
      </section>
      <ZikrPresets items={items} activeId={active.id} bn={bn} locked={locked} onSelect={select} onResetAll={() => {
        const current = source.current;
        if (current?.items.some((item) => item.count !== 0)) open({ kind: 'reset-all', source: current });
      }} />
    </div>}

    {dialog && (isEditor ? <PrayerDialog title={dialog.kind === 'add' ? addLabel : t('Edit target', 'লক্ষ্য বদলান')}
      description={dialog.kind === 'add' ? t('Add a personal phrase to count.', 'গণনার জন্য নিজের যিকির লিখুন।')
        : t('Changing the target does not reset your count.', 'লক্ষ্য বদলালে আগের গণনা রিসেট হবে না।')}
      onDismiss={() => setDialog(null)} initialFocus={dialog.kind === 'add' ? '#tasbih-arabic' : '#tasbih-target'}
      footer={<>{cancel}<button type="submit" form="tasbih-form" className="prayer-button prayer-primary" disabled={locked}>
        {dialog.kind === 'add' ? t('Save zikr', 'যিকির সংরক্ষণ করুন') : t('Save target', 'লক্ষ্য সংরক্ষণ করুন')}
      </button></>}>
      <form id="tasbih-form" className="prayer-stack" noValidate onSubmit={submit}>
        {dialog.kind === 'add' && <>
          <div className="tasbih-field">
            <label htmlFor="tasbih-arabic">{t('Arabic text', 'আরবি পাঠ')}</label>
            <textarea id="tasbih-arabic" dir="rtl" lang="ar" className="prayer-field tasbih-arabic-input" rows={2} required value={draft.arabic}
              aria-invalid={invalid === 'arabic'} aria-describedby={invalid === 'arabic' ? 'tasbih-field-error' : undefined}
              onChange={(event) => updateDraft('arabic', event.target.value)} />
          </div>
          <div className="tasbih-field">
            <label htmlFor="tasbih-transliteration">{t('Transliteration (optional)', 'উচ্চারণ (ঐচ্ছিক)')}</label>
            <input id="tasbih-transliteration" className="prayer-field" dir="auto" value={draft.transliteration} onChange={(event) => updateDraft('transliteration', event.target.value)} />
          </div>
          <div className="tasbih-field">
            <label htmlFor="tasbih-meaning">{t('Bengali meaning (optional)', 'বাংলা অর্থ (ঐচ্ছিক)')}</label>
            <input id="tasbih-meaning" className="prayer-field" lang="bn" dir="auto" value={draft.bangla} onChange={(event) => updateDraft('bangla', event.target.value)} />
          </div>
        </>}
        <div className="tasbih-field">
          <label htmlFor="tasbih-target">{t('Target', 'লক্ষ্য')}</label>
          <input id="tasbih-target" className="prayer-field" inputMode="numeric" autoComplete="off" required value={draft.target}
            aria-invalid={invalid === 'target'} aria-describedby={invalid === 'target' ? 'tasbih-field-error' : undefined}
            onChange={(event) => updateDraft('target', event.target.value)} />
        </div>
        {invalid && <p className="prayer-feedback" id="tasbih-field-error" role="alert">{invalid === 'arabic'
          ? t('Enter the Arabic text.', 'আরবি পাঠ লিখুন।')
          : t('Enter a positive whole number for the target.', 'লক্ষ্য হিসেবে একটি ধনাত্মক পূর্ণসংখ্যা লিখুন।')}</p>}
        {errorText && <p className="prayer-feedback" role="alert">{errorText}</p>}
      </form>
    </PrayerDialog> : <PrayerDialog variant="alert"
      title={dialog.kind === 'reset-all' ? t('Reset all counts?', 'সব গণনা রিসেট করবেন?') : dialog.kind === 'remove'
        ? t('Remove this zikr?', 'এই যিকির মুছবেন?') : t('Reset this count?', 'এই গণনা রিসেট করবেন?')}
      description={dialog.kind === 'reset-all' ? t('Every count will return to zero. Your zikr and targets will stay.', 'সব গণনা শূন্য হবে। যিকির ও লক্ষ্য রাখা হবে।')
        : dialog.kind === 'remove' ? t('This removes the custom phrase and its saved count.', 'নিজের এই যিকির ও এর সংরক্ষিত গণনা মুছে যাবে।')
        : t('Only this count will return to zero. Its target will stay.', 'শুধু এই গণনা শূন্য হবে। লক্ষ্য বদলাবে না।')}
      onDismiss={() => setDialog(null)} initialFocus="#tasbih-cancel"
      footer={<>{cancel}<button type="button" className="prayer-button prayer-primary" disabled={locked || error === 'changed'} onClick={confirm}>
        {dialog.kind === 'reset-all' ? resetAllLabel : dialog.kind === 'remove' ? t('Remove zikr', 'যিকির মুছুন') : t('Reset count', 'গণনা রিসেট')}
      </button></>}>
      {preview && <div className="prayer-inset prayer-stack">
        <p className={dialogItem?.arabic ? 'tasbih-arabic' : 'prayer-title'} lang={dialogItem?.arabic ? 'ar' : undefined} dir={dialogItem?.arabic ? 'rtl' : 'auto'} translate="no">{preview}</p>
        {dialog.kind !== 'reset-all' && <p className="prayer-muted">{t('Saved count:', 'সংরক্ষিত গণনা:')} {formatCount(dialog.item.count, bn)}</p>}
      </div>}
      {errorText && <p className="prayer-feedback" role="alert">{errorText}</p>}
    </PrayerDialog>)}
  </div>;
}
