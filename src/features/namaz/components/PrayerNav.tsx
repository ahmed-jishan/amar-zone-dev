'use client';

import { useId, useRef, useState } from 'react';
import { BookOpen, CalendarDays, Compass, Grid2X2, ListChecks, Settings2, Sparkles, Sunrise, TrendingUp, X } from 'lucide-react';
import ShellTabRow from '@/components/shared/ShellTabRow';

export type ActiveTab = 'dashboard' | 'qibla' | 'quran' | 'tasbih' | 'logs' | 'dua' | 'calendar' | 'insights' | 'preferences';

const primary = [
  { id: 'dashboard', bn: 'ওয়াক্ত', en: 'Times', icon: Sunrise },
  { id: 'qibla', bn: 'কিবলা', en: 'Qibla', icon: Compass },
  { id: 'quran', bn: 'কুরআন', en: 'Quran', icon: BookOpen },
] as const;

const extra = [
  { id: 'tasbih', bn: 'তাসবিহ', en: 'Tasbih', icon: Sparkles, detailBn: 'ডিজিটাল গণনা', detailEn: 'Digital counter' },
  { id: 'logs', bn: 'নামাজের লগ', en: 'Prayer logs', icon: ListChecks, detailBn: 'দিনের রেকর্ড', detailEn: 'Records by date' },
  { id: 'dua', bn: 'দোয়া ও যিকির', en: 'Duas & zikr', icon: BookOpen, detailBn: 'দৈনন্দিন পাঠ', detailEn: 'Daily readings' },
  { id: 'calendar', bn: 'ক্যালেন্ডার', en: 'Calendar', icon: CalendarDays, detailBn: 'মাসের লগ', detailEn: 'Monthly log' },
  { id: 'insights', bn: 'অগ্রগতি', en: 'Insights', icon: TrendingUp, detailBn: 'নিজের রেকর্ডের পরিসংখ্যান', detailEn: 'Stats from your records' },
  { id: 'preferences', bn: 'নামাজের সেটিংস', en: 'Prayer settings', icon: Settings2, detailBn: 'লোকেশন, হিসাব ও অ্যালার্ট', detailEn: 'Location, calculation and alerts' },
] as const;

export function prayerTabName(tab: ActiveTab, language: 'bn' | 'en') {
  return [...primary, ...extra].find(entry => entry.id === tab)?.[language] ?? '';
}

export default function PrayerNav({ activeTab, onTabChange, language }: {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  language: 'bn' | 'en';
}) {
  const bn = language === 'bn';
  const more = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [opened, setOpened] = useState(false);
  const dialogId = useId();
  const isExtra = extra.some(entry => entry.id === activeTab);

  function dismiss(restoreFocus = true) {
    more.current?.close();
    setOpened(false);
    if (restoreFocus) opener.current?.focus();
  }

  return <>
    <ShellTabRow className="sahn-nav" aria-label={bn ? 'নামাজের বিভাগ' : 'Prayer sections'}>
      {primary.map(({ id, icon: Icon, ...labels }) => <button key={id} type="button" aria-pressed={id === activeTab} onClick={() => onTabChange(id)}>
        <Icon size={19} aria-hidden="true" />{labels[language]}
      </button>)}
      <button type="button" ref={opener} data-current={isExtra} aria-haspopup="dialog" aria-controls={dialogId} aria-expanded={opened} onClick={() => {
        more.current?.showModal();
        setOpened(true);
      }}><Grid2X2 size={19} aria-hidden="true" />{bn ? 'আরও' : 'More'}</button>
    </ShellTabRow>
    <dialog className="sahn-more-sheet" ref={more} id={dialogId} aria-labelledby={`${dialogId}-title`} aria-modal="true" onCancel={event => {
      event.preventDefault();
      dismiss();
    }} onKeyDown={event => {
      if (event.key !== 'Tab') return;
      const controls = Array.from(event.currentTarget.querySelectorAll('button:not([disabled])')) as HTMLButtonElement[];
      const active = document.activeElement;
      if (event.shiftKey && active === controls[0]) { event.preventDefault(); controls.at(-1)?.focus(); }
      else if (!event.shiftKey && active === controls.at(-1)) { event.preventDefault(); controls[0]?.focus(); }
    }}>
      <header className="sahn-more-head">
        <h2 id={`${dialogId}-title`}>{bn ? 'আরও নামাজের টুল' : 'More prayer tools'}</h2>
        <button className="sahn-button sahn-icon-button" type="button" data-back-dismiss aria-label={bn ? 'বন্ধ করুন' : 'Close'} onClick={() => dismiss()}><X size={19} aria-hidden="true" /></button>
      </header>
      <ul className="sahn-more-items">
        {extra.map(({ id, icon: Icon, detailBn, detailEn, ...labels }) => <li key={id}>
          <button type="button" aria-label={labels[language]} aria-current={activeTab === id ? 'true' : undefined} onClick={() => {
            dismiss(activeTab === id);
            onTabChange(id);
          }}><Icon size={20} aria-hidden="true" /><span><strong>{labels[language]}</strong><small>{bn ? detailBn : detailEn}</small></span></button>
        </li>)}
      </ul>
    </dialog>
  </>;
}
