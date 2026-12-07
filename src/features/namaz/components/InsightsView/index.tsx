'use client';

import { useMemo, useRef, useState, type MouseEvent } from 'react';
import { ChevronLeft, ChevronRight, CircleHelp, TrendingUp } from 'lucide-react';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import { PRAYER_NAMES, PRAYER_NAME_LABELS } from '../../constants/prayerNames';
import { useLogsStore } from '../../store/logsStore';
import type { PrayerStatus } from '../../types/prayer.types';
import { buildPrayerInsights, getInsightDay, getInsightMonths, getInsightStreak, shiftInsightMonth } from '../../utils/analyticsHelpers';
import PrayerDialog from '../PrayerDialog';
import PrayerToolHeader from '../PrayerToolHeader';
import ConsistencyChart from './ConsistencyChart';
import Heatmap from './Heatmap';
import { insightsFormat } from './format';
import './insights.css';

const STATUS_LABELS: Record<PrayerStatus, { en: string; bn: string }> = {
  onTime: { en: 'On time', bn: 'সময়মতো' },
  jamaat: { en: 'Jamaat', bn: 'জামাতে' },
  late: { en: 'Late', bn: 'দেরিতে' },
  missed: { en: 'Marked missed', bn: 'মিস হিসেবে চিহ্নিত' },
  pending: { en: 'Unrecorded', bn: 'নথিভুক্ত নয়' },
};

type Overlay = { kind: 'method' } | { kind: 'day'; date: string };

export default function InsightsView({ today }: { today: string }) {
  const logs = useLogsStore((state) => state.logs);
  const language = useSettingsStore((state) => state.language);
  const bn = language === 'bn';
  const format = insightsFormat[language];
  const [monthOverride, setMonthOverride] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const monthSelect = useRef<HTMLSelectElement>(null);
  const thisMonth = today.slice(0, 7);
  const month = monthOverride && monthOverride < thisMonth ? monthOverride : thisMonth;
  const previousMonth = shiftInsightMonth(month, -1);
  const monthOptions = useMemo(() => getInsightMonths(logs, today), [logs, today]);
  const report = useMemo(() => buildPrayerInsights(logs, month, today), [logs, month, today]);
  const streak = useMemo(() => getInsightStreak(logs, today), [logs, today]);
  const months = monthOptions.includes(month) ? monthOptions : [...monthOptions, month].sort().reverse();
  const selectedDate = overlay?.kind === 'day' ? overlay.date : null;
  const selectedDay = selectedDate && selectedDate <= today ? getInsightDay(logs[selectedDate]) : null;

  function chooseMonth(key: string) {
    setMonthOverride(key === thisMonth ? null : key);
  }

  function openDialog(event: MouseEvent<HTMLButtonElement>, next: Overlay) {
    event.currentTarget.focus({ preventScroll: true });
    setOverlay(next);
  }

  function dismissDialog() {
    setOverlay(null);
    if (selectedDate && (!selectedDate.startsWith(`${month}-`) || selectedDate > today)) {
      requestAnimationFrame(() => monthSelect.current?.focus({ preventScroll: true }));
    }
  }

  return (
    <div className="prayer-stack insights-view" data-testid="prayer-insights" data-month={month} data-today={today}>
      <PrayerToolHeader title={bn ? 'নামাজের পর্যালোচনা' : 'Prayer Insights'} eyebrow={bn ? 'নামাজের দিনলিপি' : 'Prayer journal'}
        description={bn ? 'নামাজের রেকর্ড মাস ধরে দেখুন, প্রতিদিনের হিসাব ও পাঁচ ওয়াক্তের ধারা বুঝুন।' : 'Review your prayer records month by month, from daily totals to patterns across the five prayers.'}
        icon={TrendingUp} action={
          <button className="prayer-button" type="button" aria-haspopup="dialog" onClick={(event) => openDialog(event, { kind: 'method' })}>
            <CircleHelp aria-hidden="true" size={17} />{bn ? 'হিসাবের নিয়ম' : "How it's counted"}
          </button>
        }
      />

      <section className="prayer-glass insights-summary" aria-labelledby="insights-period">
        <div className="insights-period-head">
          <div aria-live="polite" aria-atomic="true">
            <p className="insights-kicker">{bn ? 'মাসিক প্রতিবেদন' : 'Monthly report'}</p>
            <h2 id="insights-period" className="prayer-title"><time dateTime={month}>{format.month(month)}</time></h2>
            <p className="prayer-muted insights-period-dates">
              <time dateTime={report.start}>{format.shortDate(report.start)}</time>
              {report.end !== report.start && <> {bn ? 'থেকে' : 'to'} <time dateTime={report.end}>{format.shortDate(report.end)}</time></>}
            </p>
          </div>
          <div className="insights-period-controls" role="group" aria-label={bn ? 'প্রতিবেদনের সময়কাল' : 'Report period'}>
            <button type="button" className="prayer-button prayer-icon-button" data-testid="insights-prev-month"
              aria-label={bn ? 'আগের মাস' : 'Previous month'} aria-disabled={previousMonth === month}
              onClick={() => { if (previousMonth !== month) chooseMonth(previousMonth); }}>
              <ChevronLeft aria-hidden="true" size={19} />
            </button>
            <select className="prayer-field" ref={monthSelect} data-testid="insights-month" aria-label={bn ? 'প্রতিবেদনের মাস' : 'Report month'}
              value={month} onChange={(event) => chooseMonth(event.currentTarget.value)}>
              {months.map((key) => <option key={key} value={key}>{format.month(key)}</option>)}
            </select>
            <button type="button" className="prayer-button prayer-icon-button" data-testid="insights-next-month"
              aria-label={bn ? 'পরের মাস' : 'Next month'} aria-disabled={month === thisMonth}
              onClick={() => { if (month < thisMonth) chooseMonth(shiftInsightMonth(month, 1)); }}>
              <ChevronRight aria-hidden="true" size={19} />
            </button>
          </div>
        </div>

        <div className="insights-scorecard">
          <div className="prayer-inset insights-score">
            <div className="insights-score-header">
              <p className="insights-kicker">{bn ? 'আদায়ের হার' : 'Completion'}</p>
              <span className="prayer-tag">{bn ? 'রেকর্ড করা দিনে' : 'On recorded days'}</span>
            </div>
            <p className="insights-score-value" data-testid="insights-completion" data-empty={report.completionRate === null || undefined}>
              {report.completionRate === null ? (bn ? 'রেকর্ড নেই' : 'No records') : format.percent(report.completionRate)}
            </p>
            {report.completionRate !== null && <>
              <div className="insights-track" aria-hidden="true"><span data-tone="punctual" style={{ width: `${report.completionRate}%` }} /></div>
              <p className="prayer-muted">
                {bn ? `${format.count(report.slots)} ওয়াক্তের মধ্যে ${format.count(report.completed)} ওয়াক্ত আদায়` : `${format.count(report.completed)} of ${format.count(report.slots)} prayer slots completed`}
              </p>
            </>}
            {!report.recordedDays && <p className="prayer-muted" data-testid="insights-period-empty">
              {bn ? 'এই মাসে কোনো নামাজ নথিভুক্ত হয়নি। লগে একটি নামাজ চিহ্নিত করলে এখানে দেখা যাবে।' : 'No prayers were recorded this month. Mark a prayer in Logs to see it here.'}
            </p>}
          </div>

          <dl className="insights-metrics">
            <div className="prayer-inset">
              <dt>{bn ? 'রেকর্ড করা দিন' : 'Recorded days'}</dt>
              <dd><strong data-testid="insights-recorded-days">{format.count(report.recordedDays)}</strong><span> / {format.count(report.elapsedDays)}</span></dd>
            </div>
            <div className="prayer-inset">
              <dt>{bn ? 'পাঁচ ওয়াক্ত আদায়ের দিন' : 'Days with all five'}</dt>
              <dd><strong data-testid="insights-full-days">{format.count(report.fullDays)}</strong></dd>
            </div>
            <div className="prayer-inset insights-streak">
              <dt>{bn ? 'বর্তমান ধারাবাহিকতা' : 'Current streak'}</dt>
              <dd><strong data-testid="insights-streak">{format.count(streak)}</strong><span> {bn ? 'দিন' : streak === 1 ? 'day' : 'days'}</span></dd>
              <dd className="insights-streak-date">
                {bn ? <><time dateTime={today}>{format.dated(today)}</time> পর্যন্ত</> : <>As of <time dateTime={today}>{format.dated(today)}</time></>}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      <div className="insights-charts">
        <Heatmap report={report} today={today} language={language}
          onOpenDay={(event, date) => openDialog(event, { kind: 'day', date })} />
        <ConsistencyChart report={report} language={language} />
      </div>

      {overlay?.kind === 'method' && <PrayerDialog id="insights-method-dialog" onDismiss={dismissDialog}
        title={bn ? 'হিসাবের নিয়ম' : "How it's counted"}
        description={bn ? 'সব হিসাব আপনার নামাজের স্থানের তারিখ এবং নিজে চিহ্নিত করা রেকর্ডের ওপর নির্ভর করে।' : 'The report uses prayer-location dates and the statuses you record.'}>
        <dl className="insights-method">
          <div><dt>{bn ? 'আদায়ের হার' : 'Completion'}</dt><dd>{bn ? 'সময়মতো, জামাতে বা দেরিতে পড়া নামাজ আদায় হিসেবে ধরা হয়। অন্তত একটি রেকর্ড থাকা দিনে পাঁচ ওয়াক্ত ধরে হার হিসাব করা হয়। ফাঁকা দিন এবং ভবিষ্যতের দিন ধরা হয় না।' : 'On-time, Jamaat, and late prayers count as completed. The rate uses all five prayer slots on each day with at least one mark. Blank and future days do not enter the rate.'}</dd></div>
          <div><dt>{bn ? 'সময়মতো আদায়ের হার' : 'On-time rate'}</dt><dd>{bn ? 'প্রতি ওয়াক্তে শুধু চিহ্নিত নামাজের মধ্যে সময়মতো বা জামাতে পড়া নামাজের হার। চিহ্নিত না করলে তা মিস হিসেবে ধরা হয় না।' : 'Per prayer, on-time and Jamaat marks are divided by all recorded marks for that prayer. Unrecorded prayers are never treated as missed.'}</dd></div>
          <div><dt>{bn ? 'বর্তমান ধারাবাহিকতা' : 'Current streak'}</dt><dd>{bn ? 'নামাজের স্থানে আজকের দিনসহ টানা কত দিন পাঁচ ওয়াক্তই আদায় হয়েছে। আজ পাঁচ ওয়াক্ত পূর্ণ না হলে ধারাবাহিকতা শূন্য দেখায়।' : 'Counts consecutive five-prayer days ending today at your prayer location. If today is not yet a full day, the current streak is zero.'}</dd></div>
        </dl>
      </PrayerDialog>}

      {selectedDate && <PrayerDialog id="insights-day-dialog" onDismiss={dismissDialog} title={format.fullDate(selectedDate)}
        description={!selectedDay ? (bn ? 'নামাজের স্থানে এই তারিখ এখনও আসেনি।' : 'This date has not arrived at your prayer location.') : undefined}>
        {selectedDay && <>
          <p className="prayer-feedback insights-day-totals">{selectedDay.marked
            ? bn
              ? `${format.count(PRAYER_NAMES.length)} ওয়াক্তের মধ্যে ${format.count(selectedDay.completed)} আদায় · ${format.count(selectedDay.missed)} মিস হিসেবে চিহ্নিত`
              : `${format.count(selectedDay.completed)} of ${format.count(PRAYER_NAMES.length)} completed · ${format.count(selectedDay.missed)} marked missed`
            : (bn ? 'এই দিনে কোনো নামাজ নথিভুক্ত হয়নি।' : 'No prayers were recorded on this day.')}</p>
          <dl className="insights-day-prayers">
            {selectedDay.prayers.map(({ prayer, status }) => <div key={prayer}>
              <dt>{PRAYER_NAME_LABELS[prayer][language]}</dt>
              <dd className="prayer-tag" data-tone={status}>{STATUS_LABELS[status][language]}</dd>
            </div>)}
          </dl>
        </>}
      </PrayerDialog>}
    </div>
  );
}
