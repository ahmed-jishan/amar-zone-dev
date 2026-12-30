'use client'

import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, Loader2 } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Transaction } from '@/lib/types'
import { saveBlobFile } from '@/lib/native/fileSave'
import { CATEGORY_META } from '../constants'
import { cents } from '../ledger'
import { reportDays, reportPeriod, type ReportRange } from '../report'
import { selectMoneyReport, sharePercents } from '../selectors'
import { formatCurrency, moneyLocale, parseLocalDate, toLocalDateISO } from '../utils'

type Props = {
  transactions: Transaction[]
  currency_symbol: string
  currency: string
  language: 'bn' | 'en'
}

const categoryLabel = (category: string, bn: boolean) => {
  const meta = CATEGORY_META[category] || CATEGORY_META.other
  return bn ? meta.labelBn : meta.labelEn
}

export default function AnalyticsTab({ transactions, currency, currency_symbol, language }: Props) {
  const [range, setRange] = useState<ReportRange>('month')
  const [offset, setOffset] = useState(0)
  const [exporting, setExporting] = useState(false)
  const [exportMessage, setExportMessage] = useState('')
  const today = toLocalDateISO()
  const bn = language === 'bn'
  const t = (en: string, bangla: string) => bn ? bangla : en
  const money = (value: number) => formatCurrency(value, currency_symbol, bn)
  const count = (value: number) => value.toLocaleString(bn ? 'bn-BD' : 'en-US')
  const day = (iso: string, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) => parseLocalDate(iso).toLocaleDateString(bn ? 'bn-BD' : 'en-GB', options)

  const report = useMemo(() => {
    const period = reportPeriod(range, today, offset)
    const { summary, categories, byDay } = selectMoneyReport(transactions, period.start, period.end)
    const spent = Object.entries(categories.expense).sort((a, b) => b[1] - a[1])
    const shares = sharePercents(spent.map(([, value]) => value))
    const previous = selectMoneyReport(transactions, period.previousStart, period.previousEnd).summary
    return {
      ...period, ...summary, previous,
      net: summary.balance,
      categories: spent.map(([category, value], i) => ({ category, value, share: shares[i] })),
      days: reportDays(period.start, period.end).map(iso => ({ iso, day: range === 'week' ? iso : String(Number(iso.slice(8))), ...(byDay[iso] ?? { income: 0, expense: 0 }) })),
    }
  }, [transactions, today, range, offset])

  const change = (cents(report.expense) - cents(report.previous.expense)) / 100
  const empty = report.income === 0 && report.expense === 0
  const share = (value: number) => value === 0 ? `<${count(1)}%` : `${count(value)}%`
  const oldest = transactions.reduce((first, row) => row.date && row.date < first ? row.date : first, today)

  const exportPdf = async () => {
    if (exporting) return
    setExporting(true)
    setExportMessage(t('Preparing the PDF...', 'PDF তৈরি হচ্ছে...'))
    const filename = `selfsync-money-${range}-${report.start}-to-${report.end}.pdf`
    // The built-in PDF font has no Bangla letters. Use the ISO currency and English labels.
    const amount = (value: number) => formatCurrency(value, `${currency} `)
    try {
      const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
      const doc = new jsPDF()
      doc.setFillColor(11, 12, 14)
      doc.rect(0, 0, 210, 34, 'F')
      doc.setTextColor(255, 255, 255)
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(18)
      doc.text('SelfSync Money Report', 14, 16)
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(10)
      doc.text(`${report.start} to ${report.end} | ${currency}`, 14, 25)

      doc.setTextColor(20, 20, 24)
      doc.setFontSize(11)
      doc.text(`Income: ${amount(report.income)}`, 14, 46)
      doc.text(`Expense: ${amount(report.expense)}`, 14, 54)
      doc.text(`Net flow: ${amount(report.net)}`, 14, 62)
      doc.text(`Top category: ${report.categories[0] ? categoryLabel(report.categories[0].category, false) : 'No expenses'}`, 14, 70)
      doc.setFontSize(8)
      doc.text('Recorded income and spending only. Transfers, balance corrections, loans and savings are not counted.', 14, 76)

      autoTable(doc, {
        startY: 82,
        head: [['Category', 'Amount', 'Share']],
        body: report.categories.map(item => [categoryLabel(item.category, false), amount(item.value), item.share === 0 ? '<1%' : `${item.share}%`]),
        styles: { fontSize: 9 },
        headStyles: { fillColor: [201, 168, 76], textColor: [8, 12, 20] },
      })
      const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 110
      autoTable(doc, {
        startY: finalY + 10,
        head: [['Date', 'Income', 'Expense']],
        body: report.days.map(item => [item.iso, amount(item.income), amount(item.expense)]),
        styles: { fontSize: 8 },
        headStyles: { fillColor: [99, 102, 241] },
      })

      const result = await saveBlobFile(filename, doc.output('blob'), 'application/pdf')
      setExportMessage(result.uri ? t(`Saved ${result.filename}: ${result.uri}`, `সেভ হয়েছে: ${result.filename} (${result.uri})`) : t(`Download requested: ${result.filename}`, `ডাউনলোড শুরু হয়েছে: ${result.filename}`))
    } catch (error) {
      setExportMessage(bn ? 'PDF তৈরি হয়নি। আবার চেষ্টা করুন।' : error instanceof Error ? error.message : 'PDF export failed. Please try again.')
    } finally {
      setExporting(false)
    }
  }

  return <section className="space-y-3" aria-labelledby="mon-report">
    <div className="mon-studio-card-head">
      <h2 className="mon-studio-card-title" id="mon-report">{t('Report', 'রিপোর্ট')}</h2>
      <button type="button" className="mon-studio-action" onClick={exportPdf} disabled={exporting}>
        {exporting ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Download size={16} aria-hidden="true" />}PDF</button>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label={t('Report length', 'রিপোর্টের সময়')} className="flex gap-2">
        {(['week', 'month'] as const).map(item => <button key={item} type="button" aria-pressed={range === item} className={range === item ? 'mon-studio-primary' : 'mon-studio-action'}
          onClick={() => { setRange(item); setOffset(0) }}>{item === 'week' ? t('7 days', '৭ দিন') : t('Month', 'মাস')}</button>)}
      </div>
      <div className="flex min-w-0 items-center gap-1">
        <button type="button" className="mon-studio-eye" aria-label={t('Earlier period', 'আগের সময়')} disabled={report.start <= oldest} onClick={() => setOffset(offset - 1)}><ChevronLeft size={18} aria-hidden="true" /></button>
        <p className="font-semibold" aria-live="polite" data-report-period>{range === 'month' ? day(report.start, { month: 'long', year: 'numeric' }) : `${day(report.start, { day: 'numeric', month: 'short' })} – ${day(report.end)}`}</p>
        <button type="button" className="mon-studio-eye" aria-label={t('Later period', 'পরের সময়')} disabled={offset === 0} onClick={() => setOffset(offset + 1)}><ChevronRight size={18} aria-hidden="true" /></button>
      </div>
    </div>
    {exportMessage && <p role="status" className="mon-studio-tab-notice">{exportMessage}</p>}

    <div className="grid grid-cols-2 gap-2">
      <StatCard label={t('Income', 'আয়')} value={money(report.income)} />
      <StatCard label={t('Expense', 'খরচ')} value={money(report.expense)} />
    </div>
    <div className="mon-studio-card space-y-1">
      <p className="font-bold">{empty ? t('Nothing recorded in this period.', 'এই সময়ে কিছু লেখা হয়নি।') : report.net >= 0
        ? t(`${money(report.net)} more came in than went out.`, `খরচের চেয়ে আয় ${money(report.net)} বেশি।`)
        : t(`${money(-report.net)} more went out than came in.`, `আয়ের চেয়ে খরচ ${money(-report.net)} বেশি।`)}</p>
      {report.income > 0 && report.net >= 0 && <p className="mon-studio-card-note">{t(`${count(Math.floor(report.net / report.income * 100))}% of the income was not spent.`, `আয়ের ${count(Math.floor(report.net / report.income * 100))}% খরচ হয়নি।`)}</p>}
      {!empty && report.income === 0 && <p className="mon-studio-card-note">{t('No income is recorded for this period, so this is not a full picture.', 'এই সময়ে কোনো আয় লেখা নেই, তাই এটি পুরো চিত্র নয়।')}</p>}
      {report.previous.expense > 0 && <p className="mon-studio-card-note" data-report-change>{bn ? `${day(report.previousStart, { day: 'numeric', month: 'short' })} – ${day(report.previousEnd, { day: 'numeric', month: 'short' })} সময়ে খরচ ছিল ${money(report.previous.expense)}। ${change === 0 ? 'এবার সমান।' : `এবার ${money(Math.abs(change))} ${change > 0 ? 'বেশি' : 'কম'}।`}` : <>{change === 0 ? 'Spending is the same as' : change > 0
        ? `Spending is ${money(change)} more than` : `Spending is ${money(-change)} less than`}{' '}
        {day(report.previousStart, { day: 'numeric', month: 'short' })} – {day(report.previousEnd, { day: 'numeric', month: 'short' })} ({money(report.previous.expense)}).</>}</p>}
      <p className="mon-studio-card-note">{t('Transfers, balance corrections, loans and savings are not counted.', 'স্থানান্তর, ব্যালান্স সংশোধন, ঋণ ও সঞ্চয় ধরা হয়নি।')}</p>
    </div>

    {!empty && <>
      <div className="mon-studio-card">
        <h3 className="mon-studio-card-title mb-2">{t('Day by day', 'দিনে দিনে')} ({currency})</h3>
        <div className="mon-chart h-56" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={report.days} barGap={2} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--mon-border)" vertical={false} />
              <XAxis dataKey="day" tickFormatter={value => range === 'week' ? day(String(value), { weekday: 'short' }) : count(Number(value))} tick={{ fill: 'var(--mon-text-3)', fontSize: 12 }} axisLine={false} tickLine={false} minTickGap={8} />
              <YAxis width={48} tickFormatter={value => Number(value).toLocaleString(moneyLocale(currency, bn), { notation: 'compact', maximumFractionDigits: 1 })} tick={{ fill: 'var(--mon-text-3)', fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip cursor={{ fill: 'var(--mon-surface-2)' }} formatter={value => money(Number(value))} labelFormatter={(_, rows) => rows?.[0] ? day(rows[0].payload.iso) : ''}
                contentStyle={{ background: 'var(--mon-surface-2)', border: '1px solid var(--mon-border)', borderRadius: 12, color: 'var(--mon-text-1)' }} itemStyle={{ color: 'var(--mon-text-1)' }} />
              <Legend verticalAlign="top" align="left" iconType="square" iconSize={10} wrapperStyle={{ paddingBottom: 12 }} formatter={value => <span style={{ color: 'var(--mon-text-2)', fontSize: 13 }}>{value}</span>} />
              <Bar dataKey="income" name={t('Income', 'আয়')} fill="var(--mon-chart-in)" radius={[4, 4, 0, 0]} maxBarSize={22} />
              <Bar dataKey="expense" name={t('Expense', 'খরচ')} fill="var(--mon-chart-out)" radius={[4, 4, 0, 0]} maxBarSize={22} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <details className="mt-2"><summary className="mon-studio-disclosure text-sm font-semibold">{t('Show as a table', 'তালিকা আকারে দেখুন')}</summary>
          <table className="mon-report-table"><thead><tr><th scope="col">{t('Date', 'তারিখ')}</th><th scope="col">{t('Income', 'আয়')}</th><th scope="col">{t('Expense', 'খরচ')}</th></tr></thead>
            <tbody>{report.days.filter(item => item.income || item.expense).map(item => <tr key={item.iso}><th scope="row">{day(item.iso, { day: 'numeric', month: 'short' })}</th><td>{money(item.income)}</td><td>{money(item.expense)}</td></tr>)}</tbody></table>
        </details>
      </div>

      <div className="mon-studio-card space-y-3">
        <h3 className="mon-studio-card-title">{t('Where the money went', 'কোথায় খরচ হয়েছে')}</h3>
        {report.categories.map(item => <div key={item.category}>
          <div className="mon-studio-card-head text-sm"><strong>{categoryLabel(item.category, bn)}</strong><span>{money(item.value)} · {share(item.share)}</span></div>
          <div className="mon-meter mt-1" aria-hidden="true"><span style={{ width: `${item.value / report.expense * 100}%`, background: 'var(--mon-chart-out)' }} /></div>
        </div>)}
        {!report.categories.length && <p className="mon-studio-card-note">{t('No spending in this period.', 'এই সময়ে কোনো খরচ নেই।')}</p>}
      </div>
    </>}
  </section>
}

function StatCard({ label, value }: { label: string; value: string }) {
  return <div className="mon-studio-card"><p className="mon-studio-card-note">{label}</p><p className="break-words text-xl font-extrabold leading-tight">{value}</p></div>
}
