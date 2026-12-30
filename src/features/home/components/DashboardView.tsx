'use client'

import Link from 'next/link'
import { ListPlus, NotebookPen, ReceiptText } from 'lucide-react'
import { useLocalDay } from '@/app/(tabs)/tasks/hooks/useLocalDay'
import SafeRender from '@/components/shared/SafeRender'
import CommandLauncher from '@/features/commands/CommandLauncher'
import { HomePanelLink } from './HomeTabs'
import TodayDayline from './TodayDayline'
import NamazPulseCard from './NamazPulseCard'
import TodayFocusCard from './TodayFocusCard'
import TodayMailCard from './TodayMailCard'
import MoneyGlanceCard from './MoneyGlanceCard'
import TodayMarketCard from '@/features/market/TodayMarketCard'
import SetupCard from '@/features/setup/SetupCard'

export default function DashboardView({ bn, path }: { bn: boolean; path: string }) {
  const today = useLocalDay()
  const date = new Date(`${today}T12:00:00`).toLocaleDateString(bn ? 'bn-BD' : 'en-BD', { weekday: 'long', month: 'long', day: 'numeric' })
  return (
    <>
      <SafeRender name="Dayline" fallback={<h1 className="today-heading">{bn ? 'আজ' : 'Today'}</h1>}><TodayDayline bn={bn} today={today} date={date} /></SafeRender>
      <SafeRender name="Setup" fallback={null}><SetupCard bn={bn} /></SafeRender>
      <div className="rhythm-capture-heading">
        <p className="rhythm-section-label">{bn ? 'দ্রুত যোগ করুন' : 'Quick capture'}</p>
        <CommandLauncher bn={bn} />
      </div>
      <nav className="today-actions" aria-label={bn ? 'দ্রুত যোগ করুন' : 'Quick capture'}>
        <Link href="/tasks/?action=add" prefetch={false}><ListPlus size={19} aria-hidden="true" />{bn ? 'কাজ যোগ' : 'Add task'}</Link>
        <Link href="/money/?action=expense" prefetch={false}><ReceiptText size={19} aria-hidden="true" />{bn ? 'খরচ লিখুন' : 'Log expense'}</Link>
        <HomePanelLink href={`${path}?panel=notes&action=add`}><NotebookPen size={19} aria-hidden="true" />{bn ? 'নোট লিখুন' : 'Write note'}</HomePanelLink>
      </nav>
      <h2 className="rhythm-overview-title">{bn ? 'এক নজরে' : 'At a glance'}</h2>
      <div className="today-sections">
        <SafeRender name="Prayer" fallback={<Link className="today-card today-link" href="/namaz/" prefetch={false}>{bn ? 'সময় ও লগ দেখতে নামাজ খুলুন' : 'Open Prayer for times and logs'}</Link>}><NamazPulseCard /></SafeRender>
        <SafeRender name="Tasks" fallback={<Link className="today-card today-link" href="/tasks/" prefetch={false}>{bn ? 'তালিকা দেখতে কাজ খুলুন' : 'Open the task list'}</Link>}><TodayFocusCard today={today} bn={bn} /></SafeRender>
        <SafeRender name="Spending" fallback={<Link className="today-card today-link" href="/money/" prefetch={false}>{bn ? 'হিসাব দেখতে টাকা খুলুন' : 'Open Money for your ledger'}</Link>}><MoneyGlanceCard today={today} bn={bn} /></SafeRender>
        <SafeRender name="Mail follow-ups" fallback={<Link className="today-card today-link" href="/mail/" prefetch={false}>{bn ? 'ডাকঘর খুলুন' : 'Open Postroom'}</Link>}><TodayMailCard today={today} bn={bn} /></SafeRender>
        <SafeRender name="Market" fallback={<Link className="today-card today-link" href="/market/" prefetch={false}>{bn ? 'বাজার খুলুন' : 'Open market'}</Link>}><TodayMarketCard bn={bn} /></SafeRender>
      </div>
      <nav className="today-reports" aria-label={bn ? 'আরও দেখুন' : 'More to explore'}>
        <Link className="today-link" href="/analytics/" prefetch={false}>{bn ? 'সারাংশ ও প্রতিবেদন' : 'Summary and reports'} <span aria-hidden="true">→</span></Link>
        <Link className="today-link" href="/habits/" prefetch={false}>{bn ? 'অভ্যাস' : 'Habits'} <span aria-hidden="true">→</span></Link>
      </nav>
    </>
  )
}
