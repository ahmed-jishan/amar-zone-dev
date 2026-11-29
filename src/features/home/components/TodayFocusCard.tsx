'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { Check, Play } from 'lucide-react'
import { usePrayerClock, usePrayerTimes } from '@/features/namaz/hooks/usePrayerTimes'
import { getNextPrayer } from '@/features/namaz/utils/prayerSchedule'
import { useTaskStore } from '@/lib/store/taskStore'
import { minutesBeforePrayer, selectTodayTasks } from '../today'

type DayProps = { bn: boolean; today: string }

function TaskRows({ bn, today, minutes }: DayProps & { minutes: number }) {
  const tasks = useTaskStore((s) => s.tasks)
  const toggleComplete = useTaskStore((s) => s.toggleComplete)
  const rows = useMemo(() => selectTodayTasks(tasks, today, minutes), [tasks, today, minutes])
  const reasons = bn ? ['সময় পেরিয়েছে', 'চলছে', 'আজকের কাজ', 'তারিখ নেই'] : ['Overdue', 'In progress', 'Today', 'Unscheduled']
  const locale = bn ? 'bn-BD' : 'en-BD'
  if (!rows.length) return <p className="today-empty">{minutes ? (bn ? 'এই সময়ের মধ্যে শেষ করার মতো আনুমানিক সময় দেওয়া কাজ নেই।' : 'No ready task has a saved estimate within this time.') : (bn ? 'এখন করার মতো কোনো কাজ নেই।' : 'No tasks ready to work on today.')}</p>
  return <ol className="today-task-list">
    {rows.map(({ task, rank }) => (
      <li key={task.id}>
        <button type="button" className="today-done" aria-label={bn ? `সম্পন্ন করুন: ${task.title}` : `Complete: ${task.title}`} onClick={() => toggleComplete(task.id)}><Check size={18} aria-hidden="true" /></button>
        <Link className="today-task-name" href={`/tasks/?task=${encodeURIComponent(task.id)}`} prefetch={false}>
          <strong>{task.title}</strong>
          <small>{reasons[rank]}{task.timeEstimate && task.timeEstimate > 0 ? ` · ${task.timeEstimate.toLocaleString(locale)} ${bn ? 'মিনিট' : 'min'}` : ''}</small>
        </Link>
        <Link className="today-focus" href={`/tasks/?focus=${encodeURIComponent(task.id)}`} prefetch={false} aria-label={bn ? `ফোকাস শুরু করুন: ${task.title}` : `Start focus: ${task.title}`}><Play size={15} aria-hidden="true" />{bn ? 'শুরু' : 'Start'}</Link>
      </li>
    ))}
  </ol>
}

function PrayerFitRows({ bn, today }: DayProps) {
  const now = usePrayerClock()
  const { days } = usePrayerTimes()
  const minutes = minutesBeforePrayer(getNextPrayer(days, now)?.timestamp, now)
  if (minutes === null) return <p className="today-empty">{bn ? 'ওয়াক্তের সময় জানা নেই।' : 'No prayer time is available.'} <Link className="today-link" href="/namaz/?panel=preferences" prefetch={false}>{bn ? 'নামাজের সেটিংস' : 'Prayer settings'}</Link></p>
  if (!minutes) return <p className="today-empty">{bn ? 'পরের ওয়াক্তের প্রস্তুতির জন্য ১০ মিনিট রাখলে এখন কাজ শুরুর সময় নেই।' : 'No time left for a task after allowing 10 minutes for prayer preparation.'}</p>
  return <><p className="today-empty">{bn ? `ওয়াক্তের আগে ১০ মিনিট বাদ দিলে ${minutes.toLocaleString('bn-BD')} মিনিট থাকে।` : `${minutes} minutes until prayer, after setting aside 10 minutes to prepare.`}</p><TaskRows bn={bn} today={today} minutes={minutes} /></>
}

export default function TodayFocusCard({ bn, today }: DayProps) {
  const [minutes, setMinutes] = useState(0)
  return (
    <section className="today-card" aria-labelledby="today-tasks">
      <div className="today-card-head">
        <h2 id="today-tasks">{bn ? 'এখন করার কাজ' : 'Tasks to do next'}</h2>
        <select className="today-time-filter" aria-label={bn ? 'হাতে কত সময় আছে' : 'Time available'} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
          <option value={0}>{bn ? 'যেকোনো সময়' : 'Any duration'}</option>
          {[15, 30, 60].map((n) => <option key={n} value={n}>{bn ? `${n.toLocaleString('bn-BD')} মিনিটের মধ্যে` : `Up to ${n} min`}</option>)}
          <option value={-1}>{bn ? 'পরের ওয়াক্তের আগে' : 'Before next prayer'}</option>
        </select>
      </div>
      {minutes === -1 ? <PrayerFitRows today={today} bn={bn} /> : <TaskRows today={today} bn={bn} minutes={minutes} />}
      <Link className="today-link" href="/tasks/" prefetch={false}>{bn ? 'সব কাজ দেখুন' : 'View all tasks'} <span aria-hidden="true">→</span></Link>
    </section>
  )
}
