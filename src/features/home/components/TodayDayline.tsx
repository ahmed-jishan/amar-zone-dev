'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, type ReactNode } from 'react'
import { ArrowRight, CalendarDays, ListPlus, Play } from 'lucide-react'
import { openSession } from '@/app/(tabs)/tasks/utils/taskSessions'
import { useTaskStore } from '@/lib/store/taskStore'
import { selectTodayTasks } from '../today'

export function focusFailure(bn: boolean, storage: boolean) {
  return storage ? (bn ? 'এই ডিভাইসে ফোকাস সেশন সংরক্ষণ করা যায়নি।' : 'Could not save the focus session on this device.')
    : (bn ? 'এই কাজটি এখন ফোকাসের জন্য প্রস্তুত নয়।' : 'This task is no longer ready for focus.')
}

export function TodayStartButton({ taskId, className, label, children, onFailure }: {
  taskId: string; className: string; label?: string; children: ReactNode; onFailure: (storage: boolean) => void
}) {
  const router = useRouter()
  return <button type="button" className={className} aria-label={label} onClick={() => {
    const state = useTaskStore.getState()
    // Recheck just before the write: another session may have started since render.
    if (!state.focusedTask) {
      try {
        if (!state.canComplete(taskId) || !state.startSession(taskId, 'focus')) { onFailure(false); return }
      } catch { onFailure(true); return }
    }
    router.push('/tasks/')
  }}>{children}</button>
}

export default function TodayDayline({ bn, today, date }: { bn: boolean; today: string; date: string }) {
  const tasks = useTaskStore(s => s.tasks)
  const focused = useTaskStore(s => s.focusedTask)
  const [error, setError] = useState('')
  const session = focused && openSession(focused)
  const next = !session ? selectTodayTasks(tasks, today)[0] : undefined
  const task = session ? focused : next?.task
  const reasons = bn ? ['সময় পেরিয়েছে', 'কাজ চলছে', 'আজকের জন্য', 'তারিখ দেওয়া নেই'] : ['Overdue', 'In progress', 'Scheduled for today', 'No due date']
  const minutes = task?.timeEstimate
  const estimate = typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0
    ? ` · ${minutes.toLocaleString(bn ? 'bn-BD' : 'en-BD')} ${bn ? 'মিনিট' : 'min'}` : ''

  return (
    <>
      <header className="rhythm-heading">
        <p className="rhythm-name">{bn ? 'দিনের ছন্দ' : 'Dayline'}</p>
        <h1 className="today-heading">{bn ? 'আজ' : 'Today'}</h1>
        <time dateTime={today}><CalendarDays size={16} aria-hidden="true" />{date}</time>
      </header>
      <section className="rhythm-hero" aria-labelledby="rhythm-next">
        <svg className="rhythm-lens" viewBox="0 0 520 300" preserveAspectRatio="xMaxYMid slice" fill="none" aria-hidden="true" focusable="false">
          <defs>
            <linearGradient id="rhythm-lens-glass" x1="138" y1="6" x2="481" y2="286" gradientUnits="userSpaceOnUse">
              <stop stopColor="#e4fff1" stopOpacity=".05" />
              <stop offset=".46" stopColor="#b0f6d8" stopOpacity=".39" />
              <stop offset=".7" stopColor="#83dfea" stopOpacity=".12" />
              <stop offset="1" stopColor="#c9faff" stopOpacity=".51" />
            </linearGradient>
            <linearGradient id="rhythm-lens-edge" x1="184" y1="171" x2="457" y2="108" gradientUnits="userSpaceOnUse">
              <stop stopColor="#b1ecd6" stopOpacity=".04" />
              <stop offset=".38" stopColor="#e9fff5" stopOpacity=".68" />
              <stop offset=".62" stopColor="#f4ffee" stopOpacity=".95" />
              <stop offset="1" stopColor="#afd9ff" stopOpacity=".22" />
            </linearGradient>
          </defs>
          <path d="M185 301C180 259 219 234 276 214C340 191 347 173 347 151C347 120 313 105 316 73C319 34 372 1 443-9C474-13 499-15 523-13L523 301Z" fill="url(#rhythm-lens-glass)" stroke="url(#rhythm-lens-edge)" strokeWidth="1.5" />
          <path d="M233 306C237 268 278 248 328 228C383 206 419 181 412 146C406 114 372 96 384 64C392 41 439 6 521 0" stroke="url(#rhythm-lens-edge)" strokeWidth="1.1" />
          <path d="M294 301C313 276 352 261 392 240C443 213 473 186 463 149C456 121 433 106 442 80C450 58 471 43 518 28" stroke="url(#rhythm-lens-edge)" strokeOpacity=".54" />
          <path d="M348 300C417 270 504 225 514 172" stroke="url(#rhythm-lens-edge)" strokeOpacity=".45" />
        </svg>
        <div className="rhythm-hero-content">
          <p className="rhythm-kicker"><span aria-hidden="true" />{session
            ? (session.runningSince ? (bn ? 'ফোকাস চলছে' : 'Focus running') : (bn ? 'ফোকাস বিরতিতে' : 'Focus paused'))
            : (bn ? 'এরপর কী করবেন' : 'Up next')}</p>
          <h2 id="rhythm-next" dir="auto">{task ? task.title : (bn ? 'প্রথম কাজটা ঠিক করুন' : 'Choose your first task')}</h2>
          <p className="rhythm-context">{session ? (bn ? 'একই সেশন থেকে কাজ চালিয়ে যান।' : 'Return to the same session.')
            : next ? `${reasons[next.rank]}${estimate}` : (bn ? 'ছোট একটি কাজ যোগ করে দিন শুরু করুন।' : 'Start the day with one small task.')}</p>
          <div className="rhythm-hero-actions">
            {next ? <TodayStartButton taskId={next.task.id} className="rhythm-primary" onFailure={storage => setError(focusFailure(bn, storage))}>
              <Play size={17} aria-hidden="true" />{bn ? 'ফোকাস শুরু করুন' : 'Start focus'}
            </TodayStartButton> : <Link className="rhythm-primary" href={session ? '/tasks/' : '/tasks/?action=add'} prefetch={false}>
              {session ? <Play size={17} aria-hidden="true" /> : <ListPlus size={18} aria-hidden="true" />}
              {session ? (bn ? 'চলতি ফোকাস খুলুন' : 'Open current focus') : (bn ? 'প্রথম কাজ যোগ করুন' : 'Add your first task')}
            </Link>}
            {next && <Link className="rhythm-detail" href={`/tasks/?task=${encodeURIComponent(next.task.id)}`} prefetch={false}>
              {bn ? 'কাজ দেখুন' : 'View task'}<ArrowRight size={16} aria-hidden="true" />
            </Link>}
          </div>
          {error && next && <p className="today-action-error" role="alert">{error}</p>}
        </div>
      </section>
    </>
  )
}
