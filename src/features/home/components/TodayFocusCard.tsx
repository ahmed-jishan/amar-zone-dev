'use client'

import Link from 'next/link'
import { useMemo, useRef, useState } from 'react'
import { Check, Play } from 'lucide-react'
import type { Task } from '@/app/(tabs)/tasks/types'
import { isActive } from '@/app/(tabs)/tasks/utils/taskFilters'
import { usePrayerClock, usePrayerTimes } from '@/features/namaz/hooks/usePrayerTimes'
import { usePrefsStore } from '@/features/namaz/store/prefsStore'
import { getNextAzan } from '@/features/namaz/utils/prayerOverview'
import { useTaskStore, type TaskState } from '@/lib/store/taskStore'
import { minutesBeforePrayer, selectTodayTasks } from '../today'
import { focusFailure, TodayStartButton } from './TodayDayline'

type DayProps = { bn: boolean; today: string }
type ActionProps = { onComplete: (id: string) => void; onFocusFailure: (storage: boolean) => void }

function TaskRows({ bn, today, minutes, onComplete, onFocusFailure }: DayProps & ActionProps & { minutes: number }) {
  const tasks = useTaskStore((s) => s.tasks)
  const focusedId = useTaskStore((s) => s.focusedTask?.id)
  const rows = useMemo(() => selectTodayTasks(tasks, today, minutes), [tasks, today, minutes])
  const reasons = bn ? ['সময় পেরিয়েছে', 'চলছে', 'আজকের কাজ', 'তারিখ নেই'] : ['Overdue', 'In progress', 'Today', 'Unscheduled']
  const locale = bn ? 'bn-BD' : 'en-BD'
  if (!rows.length) return <p className="today-empty">{minutes ? (bn ? 'এই সময়ের মধ্যে শেষ করার মতো আনুমানিক সময় দেওয়া কাজ নেই।' : 'No ready task has a saved estimate within this time.') : (bn ? 'এখন করার মতো কোনো কাজ নেই।' : 'No tasks ready to work on today.')}</p>
  return <ol className="today-task-list">
    {rows.map(({ task, rank }) => (
      <li key={task.id}>
        <button type="button" className="today-done" disabled={focusedId === task.id} aria-label={bn ? `সম্পন্ন করুন: ${task.title}` : `Complete: ${task.title}`} onClick={() => onComplete(task.id)}><Check size={18} aria-hidden="true" /></button>
        <Link className="today-task-name" href={`/tasks/?task=${encodeURIComponent(task.id)}`} prefetch={false}>
          <strong>{task.title}</strong>
          <small>{reasons[rank]}{task.timeEstimate && task.timeEstimate > 0 ? ` · ${task.timeEstimate.toLocaleString(locale)} ${bn ? 'মিনিট' : 'min'}` : ''}</small>
        </Link>
        {!focusedId && <TodayStartButton taskId={task.id} className="today-focus" label={bn ? `ফোকাস শুরু করুন: ${task.title}` : `Start focus: ${task.title}`} onFailure={onFocusFailure}>
          <Play size={15} aria-hidden="true" />{bn ? 'শুরু' : 'Start'}
        </TodayStartButton>}
        {focusedId === task.id && <Link className="today-focus" href="/tasks/" prefetch={false}>{bn ? 'চলতি ফোকাস' : 'Current focus'}</Link>}
      </li>
    ))}
  </ol>
}

function PrayerFitRows({ bn, today, ...actions }: DayProps & ActionProps) {
  const now = usePrayerClock()
  const { days } = usePrayerTimes()
  const preferences = usePrefsStore(s => s.prayerTimePreferences)
  const minutes = minutesBeforePrayer(getNextAzan(days, preferences, now)?.timestamp, now)
  if (minutes === null) return <p className="today-empty">{bn ? 'ওয়াক্তের সময় জানা নেই।' : 'No prayer time is available.'} <Link className="today-link" href="/namaz/?panel=preferences" prefetch={false}>{bn ? 'নামাজের সেটিংস' : 'Prayer settings'}</Link></p>
  if (!minutes) return <p className="today-empty">{bn ? 'পরের ওয়াক্তের প্রস্তুতির জন্য ১০ মিনিট রাখলে এখন কাজ শুরুর সময় নেই।' : 'No time left for a task after allowing 10 minutes for prayer preparation.'}</p>
  return <><p className="today-empty">{bn ? `ওয়াক্তের আগে ১০ মিনিট বাদ দিলে ${minutes.toLocaleString('bn-BD')} মিনিট থাকে।` : `${minutes} minutes until prayer, after setting aside 10 minutes to prepare.`}</p><TaskRows bn={bn} today={today} minutes={minutes} {...actions} /></>
}

export default function TodayFocusCard({ bn, today }: DayProps) {
  const [minutes, setMinutes] = useState(0)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [pendingUndo, setPendingUndo] = useState<{ task: Task; entry: TaskState['undoStack'][number] } | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const storageError = bn ? 'এই পরিবর্তনটি ডিভাইসে সংরক্ষণ করা যায়নি।' : 'Could not save this change on this device.'

  function complete(id: string) {
    const state = useTaskStore.getState()
    const current = state.tasks.find(task => task.id === id)
    if (!current || !isActive(current) || state.focusedTask?.id === id || !state.canComplete(id)) {
      setError(bn ? 'এখন এই কাজটি এখানে সম্পন্ন করা যাচ্ছে না। কাজের বিস্তারিত খুলুন।' : 'This task cannot be completed here now. Open its details.')
      return
    }
    setError('')
    try {
      state.updateTask(id, { completed: true })
      const after = useTaskStore.getState()
      const task = after.tasks.find(t => t.id === id)
      const entry = after.undoStack[0]
      if (!task?.completed || !entry || entry === state.undoStack[0]) return
      setPendingUndo({ task, entry })
      setNotice(bn ? `${task.title}: সম্পন্ন হয়েছে।` : `${task.title}: completed.`)
      heading.current?.focus()
    } catch { setError(storageError) }
  }

  function undoCompletion() {
    if (!pendingUndo) return
    const state = useTaskStore.getState()
    // Never undo an unrelated action or overwrite a newer revision of this task.
    if (state.undoStack[0] !== pendingUndo.entry || state.tasks.find(t => t.id === pendingUndo.task.id) !== pendingUndo.task) {
      setPendingUndo(null)
      setError(bn ? 'এরপর আরেকটি পরিবর্তন হয়েছে। কাজের বিস্তারিত থেকে অবস্থা বদলান।' : 'A newer change prevents this undo. Use the task details to change its status.')
      heading.current?.focus()
      return
    }
    try {
      state.undo()
      setPendingUndo(null)
      setError('')
      setNotice(bn ? `${pendingUndo.task.title}: আবার খোলা হয়েছে।` : `${pendingUndo.task.title}: reopened.`)
      heading.current?.focus()
    } catch { setError(storageError) }
  }

  const actions = { onComplete: complete, onFocusFailure: (storage: boolean) => setError(focusFailure(bn, storage)) }
  return (
    <section className="today-card" aria-labelledby="today-tasks">
      <div className="today-card-head">
        <h2 id="today-tasks" ref={heading} tabIndex={-1}>{bn ? 'সময় অনুযায়ী কাজ' : 'Tasks by time'}</h2>
        <select className="today-time-filter" aria-label={bn ? 'হাতে কত সময় আছে' : 'Time available'} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
          <option value={0}>{bn ? 'যেকোনো সময়' : 'Any duration'}</option>
          {[15, 30, 60].map((n) => <option key={n} value={n}>{bn ? `${n.toLocaleString('bn-BD')} মিনিটের মধ্যে` : `Up to ${n} min`}</option>)}
          <option value={-1}>{bn ? 'পরের ওয়াক্তের আগে' : 'Before next prayer'}</option>
        </select>
      </div>
      {minutes === -1 ? <PrayerFitRows today={today} bn={bn} {...actions} /> : <TaskRows today={today} bn={bn} minutes={minutes} {...actions} />}
      <p className={notice ? 'today-status' : 'sr-only'} role="status">{notice}</p>
      {error && <p className="today-action-error" role="alert">{error}</p>}
      {pendingUndo && <button type="button" className="today-mail-btn" onClick={undoCompletion}>{bn ? 'সম্পন্ন করা পূর্বাবস্থায় ফেরান' : 'Undo completion'}</button>}
      <Link className="today-link" href="/tasks/" prefetch={false}>{bn ? 'সব কাজ দেখুন' : 'View all tasks'} <span aria-hidden="true">→</span></Link>
    </section>
  )
}
