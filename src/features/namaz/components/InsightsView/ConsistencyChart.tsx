import { BarChart3, Target } from 'lucide-react';
import type { Language } from '@/features/settings/store/settingsStore';
import { PRAYER_NAME_LABELS } from '../../constants/prayerNames';
import type { PrayerInsightReport } from '../../utils/analyticsHelpers';
import { insightsFormat } from './format';

export default function ConsistencyChart({ report, language }: { report: PrayerInsightReport; language: Language }) {
  const bn = language === 'bn';
  const format = insightsFormat[language];
  const labels = {
    punctual: bn ? 'সময়মতো' : 'on time',
    late: bn ? 'দেরিতে' : 'late',
    missed: bn ? 'মিস' : 'missed',
  };

  return (
    <section className="prayer-glass insights-chart" aria-labelledby="insights-by-prayer-title" data-testid="insights-breakdown">
      <header className="insights-chart-head">
        <span className="insights-chart-icon"><BarChart3 size={18} aria-hidden="true" /></span>
        <div>
          <h2 className="prayer-title" id="insights-by-prayer-title">{bn ? 'ওয়াক্তভিত্তিক হিসাব' : 'By prayer'}</h2>
          <p className="prayer-muted">{bn ? 'শুধু নির্বাচিত মাসের রেকর্ড। জামাতে পড়া নামাজ সময়মতো হিসেবে ধরা হয়।' : 'Selected month only. Jamaat counts as on time.'}</p>
        </div>
      </header>

      <ul className="insights-prayers" role="list">
        {report.prayers.map((row, index) => (
          <li className="insights-prayer" key={row.prayer} data-testid={`insights-prayer-${row.prayer}`}>
            <div className="insights-prayer-head">
              <span className="insights-prayer-index" aria-hidden="true">{format.count(0)}{format.count(index + 1)}</span>
              <h3>{PRAYER_NAME_LABELS[row.prayer][language]}</h3>
              <p className="insights-prayer-rate">
                {row.onTimeRate === null ? (bn ? 'রেকর্ড নেই' : 'No records') : <><strong>{format.percent(row.onTimeRate)}</strong> {labels.punctual}</>}
              </p>
            </div>
            {row.marked > 0 && <>
              <div className="insights-track" aria-hidden="true">
                {(['punctual', 'late', 'missed'] as const).map((tone) => row[tone] > 0 && (
                  <span key={tone} data-tone={tone} style={{ flexGrow: row[tone] }} />
                ))}
              </div>
              <ul className="insights-prayer-counts" role="list">
                {(['punctual', 'late', 'missed'] as const).map((tone) => (
                  <li key={tone}><span className="insights-count-dot" data-tone={tone} aria-hidden="true" />{format.count(row[tone])} {labels[tone]}</li>
                ))}
              </ul>
            </>}
          </li>
        ))}
      </ul>

      {report.bestPrayers.length > 0 && (
        <div className="prayer-inset insights-highlight">
          <Target size={18} aria-hidden="true" />
          <div>
            <p className="insights-kicker">{bn ? 'রেকর্ডে সর্বোচ্চ আদায়ের হার' : 'Highest recorded completion'}</p>
            <p><strong>{format.list(report.bestPrayers.map(({ prayer }) => PRAYER_NAME_LABELS[prayer][language]))}</strong>
              {' · '}{format.percent(Math.round(report.bestPrayers[0].completed / report.bestPrayers[0].marked * 100))}</p>
            <p className="prayer-muted">{bn ? 'সময়মতো, জামাতে বা দেরিতে পড়া নামাজের হিসাব।' : 'Includes late prayers as well as on-time and Jamaat marks.'}</p>
          </div>
        </div>
      )}
    </section>
  );
}
