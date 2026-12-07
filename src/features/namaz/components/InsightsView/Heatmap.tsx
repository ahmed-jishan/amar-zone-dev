import { useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { CalendarDays, ChevronDown, Minus, X } from 'lucide-react';
import type { Language } from '@/features/settings/store/settingsStore';
import { PRAYER_NAMES } from '../../constants/prayerNames';
import type { PrayerInsightReport } from '../../utils/analyticsHelpers';
import { insightsFormat } from './format';

const WEEKDAYS = {
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  bn: ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'],
};

export default function Heatmap({ report, today, language, onOpenDay }: {
  report: PrayerInsightReport;
  today: string;
  language: Language;
  onOpenDay: (event: MouseEvent<HTMLButtonElement>, date: string) => void;
}) {
  const bn = language === 'bn';
  const format = insightsFormat[language];
  const grid = useRef<HTMLDivElement>(null);
  const [focusedDate, setFocusedDate] = useState<string | null>(null);
  const tabDate = report.days.find(({ date, result }) => date === focusedDate && result)?.date
    ?? (today === report.end ? today : report.days.find(({ result }) => result?.marked)?.date ?? report.start);
  const prayersPerDay = format.count(PRAYER_NAMES.length);
  const weekCount = Math.ceil((report.firstWeekday + report.days.length) / 7);

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let next: number;
    switch (event.key) {
      case 'ArrowLeft': next = index - 1; break;
      case 'ArrowRight': next = index + 1; break;
      case 'ArrowUp': next = index - 7; break;
      case 'ArrowDown': next = index + 7; break;
      case 'Home': next = 0; break;
      case 'End': next = report.elapsedDays - 1; break;
      default: return;
    }
    event.preventDefault();
    if (next < 0 || next >= report.elapsedDays) return;
    grid.current?.querySelector<HTMLButtonElement>(`button[data-date="${report.days[next].date}"]`)?.focus();
  }

  function renderCell(index: number) {
    const day = report.days[index];
    if (!day) return <span key={index} role="gridcell" aria-disabled="true" />;
    const { date, result } = day;
    if (!result) return (
      <span className="insights-day" key={date} role="gridcell" aria-disabled="true" data-date={date} data-state="future"
        aria-label={`${format.fullDate(date)}: ${bn ? 'আগামী দিন' : 'Future date'}`}>{format.count(index + 1)}</span>
    );

    const { completed, missed, marked, unrecorded } = result;
    const state = completed > 0 ? 'completed' : missed > 0 ? 'missed' : 'unrecorded';
    const totalLabel = marked
      ? bn
        ? `${prayersPerDay} ওয়াক্তের মধ্যে ${format.count(completed)} আদায়, ${format.count(missed)} মিস হিসেবে চিহ্নিত, ${format.count(unrecorded)} নথিভুক্ত নয়`
        : `${format.count(completed)} of ${prayersPerDay} completed, ${format.count(missed)} marked missed, ${format.count(unrecorded)} unrecorded`
      : (bn ? 'কোনো রেকর্ড নেই' : 'No records');

    return (
      <div role="gridcell" key={date}>
        <button type="button" className="insights-day" data-date={date} data-state={state} data-completed={completed}
          aria-label={`${format.fullDate(date)}: ${totalLabel}`} aria-current={date === today ? 'date' : undefined} aria-haspopup="dialog"
          tabIndex={date === tabDate ? 0 : -1} onFocus={() => setFocusedDate(date)} onKeyDown={(event) => moveFocus(event, index)}
          onClick={(event) => onOpenDay(event, date)}>
          <span aria-hidden="true">{format.count(index + 1)}</span>
          <span className="insights-day-marker" aria-hidden="true">
            {state === 'completed' ? `${format.count(completed)}/${prayersPerDay}` : state === 'missed' ? <X size={13} /> : <Minus size={13} />}
          </span>
        </button>
      </div>
    );
  }

  return (
    <section className="prayer-glass insights-chart" aria-labelledby="insights-heatmap-title" data-testid="insights-heatmap">
      <header className="insights-chart-head">
        <span className="insights-chart-icon"><CalendarDays size={18} aria-hidden="true" /></span>
        <div>
          <h2 className="prayer-title" id="insights-heatmap-title">{bn ? 'প্রতিদিনের হিসাব' : 'Daily rhythm'}</h2>
          <p className="prayer-muted">{bn ? 'বিস্তারিত দেখতে একটি দিন বেছে নিন। আজকের তারিখ ঘেরা আছে।' : 'Select a day for details. Today is outlined.'}</p>
        </div>
      </header>

      <p id="insights-heatmap-keys" className="sr-only">
        {bn ? 'তারিখ বদলাতে তীরচিহ্নের কী চাপুন। Home ও End দিয়ে প্রথম বা শেষ দিনে যান।' : 'Use the arrow keys to move between dates. Home and End go to the first or last available day.'}
      </p>
      <div className="insights-days" ref={grid} role="grid" aria-labelledby="insights-heatmap-title" aria-describedby="insights-heatmap-keys">
        <div className="insights-week" role="row">
          {WEEKDAYS[language].map((day) => <span key={day} className="insights-weekday" role="columnheader">{day}</span>)}
        </div>
        {Array.from({ length: weekCount }, (_, week) => <div className="insights-week" role="row" key={week}>
          {Array.from({ length: 7 }, (_, column) => renderCell(week * 7 + column - report.firstWeekday))}
        </div>)}
      </div>

      <ul className="insights-legend" role="list" aria-label={bn ? 'চিহ্নের অর্থ' : 'Day key'}>
        <li><span className="insights-cell-key" data-state="completed" data-completed="5" aria-hidden="true" />{bn ? '১–৫ ওয়াক্ত আদায়' : '1–5 completed'}</li>
        <li><span className="insights-cell-key" data-state="missed" aria-hidden="true"><X size={12} /></span>{bn ? 'আদায় নেই, মিস চিহ্নিত' : 'None completed, marked missed'}</li>
        <li><span className="insights-cell-key" data-state="unrecorded" aria-hidden="true"><Minus size={12} /></span>{bn ? 'রেকর্ড নেই' : 'No records'}</li>
        <li><span className="insights-cell-key" data-state="future" aria-hidden="true" />{bn ? 'আগামী দিন' : 'Future date'}</li>
      </ul>

      <details className="prayer-inset insights-table-disclosure" data-testid="insights-daily-totals">
        <summary>{bn ? 'দৈনিক হিসাবের তালিকা' : 'Daily totals table'}<ChevronDown size={16} aria-hidden="true" /></summary>
        <table className="insights-table">
          <caption className="sr-only">{bn ? 'এই মাসের দৈনিক হিসাব, ভবিষ্যতের দিন বাদে' : 'Daily totals for this report month, excluding future dates'}</caption>
          <thead><tr>
            <th scope="col">{bn ? 'তারিখ' : 'Date'}</th>
            <th scope="col">{bn ? 'আদায়' : 'Done'}</th>
            <th scope="col">{bn ? 'মিস' : 'Missed'}</th>
            <th scope="col">{bn ? 'লেখা হয়নি' : 'Unrecorded'}</th>
          </tr></thead>
          <tbody>
            {report.days.map(({ date, result }) => result && <tr key={date} data-date={date}>
              <th scope="row"><time dateTime={date}>{format.shortDate(date)}</time></th>
              {result.marked ? <>
                <td>{format.count(result.completed)}/{prayersPerDay}</td>
                <td>{format.count(result.missed)}</td>
                <td>{format.count(result.unrecorded)}</td>
              </> : <td colSpan={3}>{bn ? 'কোনো রেকর্ড নেই' : 'No records'}</td>}
            </tr>)}
          </tbody>
        </table>
      </details>
    </section>
  );
}
