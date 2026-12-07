'use client';

import { useId, useState } from 'react';
import { BookOpen, CalendarDays, ChevronRight, Compass, Grid2X2, ListChecks, Settings2, Sparkles, Sunrise, TrendingUp } from 'lucide-react';
import ShellTabRow from '@/components/shared/ShellTabRow';
import PrayerDialog from './PrayerDialog';

export type ActiveTab = 'dashboard' | 'qibla' | 'quran' | 'tasbih' | 'logs' | 'dua' | 'calendar' | 'insights' | 'preferences';

const primary = [
  { id: 'dashboard', bn: 'ওয়াক্ত', en: 'Times', icon: Sunrise },
  { id: 'qibla', bn: 'কিবলা', en: 'Qibla', icon: Compass },
  { id: 'quran', bn: 'কুরআন', en: 'Quran', icon: BookOpen },
] as const;

const extra = [
  { id: 'tasbih', group: 'reading', bn: 'তাসবিহ', en: 'Tasbih', icon: Sparkles, detailBn: 'লক্ষ্য ঠিক করে গণনা করুন', detailEn: 'Count with personal targets' },
  { id: 'dua', group: 'reading', bn: 'দোয়া ও যিকির', en: 'Duas & zikr', icon: BookOpen, detailBn: 'দৈনন্দিন পাঠ ও নিজস্ব সংগ্রহ', detailEn: 'Daily readings and your own collection' },
  { id: 'logs', group: 'records', bn: 'নামাজের লগ', en: 'Prayer logs', icon: ListChecks, detailBn: 'তারিখ অনুযায়ী রেকর্ড দেখুন', detailEn: 'Find and update records by date' },
  { id: 'calendar', group: 'records', bn: 'ক্যালেন্ডার', en: 'Calendar', icon: CalendarDays, detailBn: 'এক নজরে মাসের রেকর্ড', detailEn: 'See a month of prayer records' },
  { id: 'insights', group: 'records', bn: 'অগ্রগতি', en: 'Insights', icon: TrendingUp, detailBn: 'নিজের রেকর্ডের পরিসংখ্যান', detailEn: 'Patterns in your own records' },
  { id: 'preferences', group: 'settings', bn: 'নামাজের সেটিংস', en: 'Prayer settings', icon: Settings2, detailBn: 'অবস্থান, হিসাব ও রিমাইন্ডার', detailEn: 'Location, calculation and reminders' },
] as const;

const groups = [
  { id: 'reading', en: 'Read & remember', bn: 'পাঠ ও স্মরণ' },
  { id: 'records', en: 'Record & reflect', bn: 'রেকর্ড ও পর্যালোচনা' },
  { id: 'settings', en: 'Personalize', bn: 'নিজের মতো সাজান' },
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
  const [opened, setOpened] = useState(false);
  const dialogId = useId();
  const isExtra = extra.some(entry => entry.id === activeTab);

  return <>
    <ShellTabRow className="sahn-nav" aria-label={bn ? 'নামাজের বিভাগ' : 'Prayer sections'}>
      {primary.map(({ id, icon: Icon, ...labels }) => <button key={id} type="button" aria-pressed={id === activeTab} onClick={() => onTabChange(id)}>
        <Icon size={19} aria-hidden="true" />{labels[language]}
      </button>)}
      <button type="button" data-current={isExtra} aria-haspopup="dialog" aria-controls={opened ? dialogId : undefined} aria-expanded={opened} onClick={() => setOpened(true)}>
        <Grid2X2 size={19} aria-hidden="true" />{bn ? 'আরও' : 'More'}
      </button>
    </ShellTabRow>
    {opened && <PrayerDialog id={dialogId} title={bn ? 'আরও নামাজের টুল' : 'More prayer tools'}
      description={bn ? 'পড়ুন, গণনা করুন আর নামাজের রেকর্ড দেখুন।' : 'Read, remember, and revisit your prayer records.'} onDismiss={() => setOpened(false)}>
      <div className="prayer-more-groups">
        {groups.map(group => <section className="prayer-more-group" key={group.id} aria-labelledby={`${dialogId}-${group.id}`}>
          <h3 id={`${dialogId}-${group.id}`}>{group[language]}</h3>
          <ul className="prayer-more-items">
            {extra.filter(entry => entry.group === group.id).map(({ id, icon: Icon, detailBn, detailEn, ...labels }) => <li key={id}>
              <button type="button" aria-label={labels[language]} aria-current={activeTab === id ? 'page' : undefined} onClick={() => { setOpened(false); onTabChange(id); }}>
                <span className="prayer-more-icon"><Icon size={18} aria-hidden="true" /></span>
                <span><strong>{labels[language]}</strong><small>{bn ? detailBn : detailEn}</small></span>
                <ChevronRight className="prayer-more-arrow" size={15} aria-hidden="true" />
              </button>
            </li>)}
          </ul>
        </section>)}
      </div>
    </PrayerDialog>}
  </>;
}
