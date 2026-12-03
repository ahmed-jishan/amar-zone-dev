// app/(tabs)/namaz/components/NamazTabWrapper.tsx
'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Sun, Settings2 } from 'lucide-react';
import PrayerNav, { prayerTabName, type ActiveTab } from './PrayerNav';
import DashboardView from './DashboardView';
import { usePrayerTimes } from '../hooks/usePrayerTimes';
import { useLocationSync } from '../hooks/useLocationSync';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import SafeRender from '@/components/shared/SafeRender';
import '../namaz-globals.css';
import '../namaz-sanctuary.css';

function TabLoading() {
  const bn = useSettingsStore(s => s.language === 'bn');
  return <div className="sahn-card p-4 text-sm" role="status">{bn ? 'খোলা হচ্ছে…' : 'Opening…'}</div>;
}

const LogsView = dynamic(() => import('./LogsView'), { loading: TabLoading });
const CalendarView = dynamic(() => import('./CalendarView'), { loading: TabLoading });
const QiblaView = dynamic(() => import('./QiblaView'), { loading: TabLoading });
const TasbihView = dynamic(() => import('./TasbihView'), { loading: TabLoading });
const DuaView = dynamic(() => import('./DuaView'), { loading: TabLoading });
const QuranView = dynamic(() => import('./QuranView'), { loading: TabLoading });
const InsightsView = dynamic(() => import('./InsightsView'), { loading: TabLoading });
const PreferencesView = dynamic(() => import('./PreferencesView'), { loading: TabLoading });

export function NamazTabWrapper() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const previousTab = useRef<ActiveTab>('dashboard');
  const panel = useRef<HTMLElement>(null);
  const language = useSettingsStore(s => s.language);
  const bn = language === 'bn';
  const locationSync = useLocationSync();
  const { data: prayerTimes, days, date } = usePrayerTimes();

  const handleTabChange = useCallback((tab: ActiveTab) => {
    setActiveTab(tab);
  }, []);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('panel') === 'preferences') setActiveTab('preferences');
    const openQibla = () => handleTabChange('qibla');
    const openDua = () => handleTabChange('dua');
    window.addEventListener('namaz:open-qibla', openQibla);
    window.addEventListener('namaz:open-dua', openDua);
    return () => {
      window.removeEventListener('namaz:open-qibla', openQibla);
      window.removeEventListener('namaz:open-dua', openDua);
    };
  }, [handleTabChange]);

  useEffect(() => {
    if (previousTab.current === activeTab) return;
    previousTab.current = activeTab;
    const scroller = panel.current?.closest('.shell-content');
    if (scroller) scroller.scrollTop = 0;
    panel.current?.focus({ preventScroll: true });
  }, [activeTab]);

  useEffect(() => {
    const back = (event: Event) => {
      if (event.defaultPrevented || activeTab === 'dashboard') return;
      event.preventDefault();
      setActiveTab('dashboard');
    };
    window.addEventListener('selfsync:back', back);
    return () => window.removeEventListener('selfsync:back', back);
  }, [activeTab]);

  return (
    <div className="namaz-root sahn-root">
      <header className="sahn-header sahn-width">
        <div>
          <p className="sahn-kicker"><Sun aria-hidden="true" size={15} />{bn ? 'ইবাদতের সময়' : 'A space for prayer'}</p>
          <h1>{bn ? 'নামাজ' : 'Namaz'}</h1>
        </div>
        {activeTab === 'dashboard' && <button type="button" className="sahn-button" onClick={() => handleTabChange('preferences')}><Settings2 aria-hidden="true" size={16} />{bn ? 'সময় ও পদ্ধতি' : 'Time & method'}</button>}
      </header>
      <PrayerNav
        activeTab={activeTab} 
        onTabChange={handleTabChange} 
        language={language}
      />
      
      <section className="sahn-width sahn-panel" tabIndex={-1} aria-label={prayerTabName(activeTab, language)} ref={panel}>
              <SafeRender
                key={activeTab}
                name={`Namaz ${activeTab}`}
                fallback={<div role="alert" className="rounded-2xl p-5 text-sm font-semibold nz-card nz-text">{language === 'bn' ? 'এই অংশটি খোলা যায়নি। অন্য ট্যাব থেকে ফিরে আবার চেষ্টা করুন।' : 'This section could not be opened. Switch tabs and try again.'}</div>}
              >
                {activeTab === 'dashboard' && (
                  <DashboardView
                    prayerTimesResponse={prayerTimes}
                    date={date}
                    days={days}
                    locationLabel={locationSync.label ? `${locationSync.location.source === 'device' ? (language === 'bn' ? 'সংরক্ষিত GPS' : 'Saved GPS') : (language === 'bn' ? 'ম্যানুয়াল' : 'Manual')}: ${locationSync.label}` : ''}
                    locationStatus={locationSync.status}
                    onConfigure={() => handleTabChange('preferences')}
                    onOpenQuran={() => handleTabChange('quran')}
                    language={language}
                  />
                )}
                {activeTab === 'logs' && <LogsView today={date} />}
                {activeTab === 'calendar' && <CalendarView today={date} />}
                {activeTab === 'qibla' && <QiblaView language={language} detecting={locationSync.status === 'loading'} onConfigure={() => handleTabChange('preferences')} />}
                {activeTab === 'tasbih' && <TasbihView />}
                {activeTab === 'dua' && <DuaView />}
                {activeTab === 'quran' && <QuranView />}
                {activeTab === 'insights' && <InsightsView />}
                {activeTab === 'preferences' && <PreferencesView />}
              </SafeRender>
      </section>

    </div>
  );
}
