'use client'

import Link from 'next/link'
import { useMemo, useRef, useState } from 'react'
import { Clock3, Mail, Reply } from 'lucide-react'
import type { Task } from '@/app/(tabs)/tasks/types'
import { snoozeMailFollowUp, waitingMailSource } from '@/features/mail/followUp'
import { DurableStorageError } from '@/lib/store/durablePersist'
import { useTaskStore } from '@/lib/store/taskStore'
import { offsetDay } from '@/lib/utils/helpers'
import { selectTodayMail } from '../today'

type DayProps = { today: string; bn: boolean }
const FOLLOW_UP_PREVIEW = 2

function MailRow({ task, due, today, bn, onFinish }: DayProps & { task: Task; due: string; onFinish: (message: string) => void }) {
  const [day, setDay] = useState('')
  const [error, setError] = useState('')
  const canComplete = useTaskStore(s => s.canComplete(task.id))
  const tomorrow = offsetDay(today, 1)
  const overdue = due < today
  const date = (key: string) => new Date(`${key}T12:00:00`).toLocaleDateString(bn ? 'bn-BD' : 'en-BD', { day: 'numeric', month: 'short', year: 'numeric' })

  function finish(snoozeUntil?: string) {
    try {
      if (snoozeUntil !== undefined) {
        snoozeMailFollowUp(task.id, snoozeUntil, bn)
        onFinish(bn ? `${task.title}: নতুন তারিখ ${date(snoozeUntil)}।` : `${task.title}: snoozed until ${date(snoozeUntil)}.`)
      } else {
        useTaskStore.getState().updateTask(task.id, { completed: true })
        onFinish(bn ? `${task.title}: সম্পন্ন হয়েছে।` : `${task.title}: marked done.`)
      }
    } catch (e) {
      setError(e instanceof Error && !(e instanceof DurableStorageError) ? e.message : bn ? 'এই পরিবর্তনটি ডিভাইসে সংরক্ষণ করা যায়নি।' : 'Could not save this change on this device.')
    }
  }

  return <li className="today-mail-row">
    <strong dir="auto">{task.title}</strong>
    <p className={overdue ? 'today-mail-overdue' : undefined}>
      {overdue ? (bn ? 'সময় পেরিয়েছে: ' : 'Overdue: ') : (bn ? 'আজ নির্ধারিত: ' : 'Due today: ')}<time dateTime={due}>{date(due)}</time>
    </p>
    {!canComplete && <p>{bn ? 'আগে নির্ভরশীল কাজটি শেষ করুন।' : 'Finish the required task first.'}</p>}
    <div className="today-mail-actions">
      <button type="button" className="today-mail-btn" disabled={!canComplete} onClick={() => finish()}>{bn ? 'সম্পন্ন' : 'Done'}</button>
      <details className="today-mail-snooze" onToggle={() => setError('')}>
        <summary className="today-mail-btn">{bn ? 'পিছিয়ে দিন' : 'Snooze'}</summary>
        <form noValidate className="today-mail-dates" onSubmit={event => { event.preventDefault(); finish(day) }}>
          <button type="button" className="today-mail-btn" onClick={() => finish(tomorrow)}>{bn ? 'আগামীকাল' : 'Tomorrow'}</button>
          <label>{bn ? 'অন্য তারিখ' : 'Choose a date'}<input type="date" required min={tomorrow} value={day} onChange={event => { setDay(event.target.value); setError('') }} /></label>
          <button className="today-mail-btn" type="submit" disabled={!day}>{bn ? 'তারিখ প্রয়োগ করুন' : 'Apply date'}</button>
        </form>
      </details>
    </div>
    {error && <p role="alert" className="today-mail-overdue">{error}</p>}
    <div className="today-mail-links">
      {task.mailFollowUp?.source && <Link className="today-link" prefetch={false} href={`/mail/?followUp=${encodeURIComponent(task.id)}`}>{bn ? 'কথোপকথন খুলুন' : 'Open conversation'}</Link>}
      <Link className="today-link" prefetch={false} href={`/tasks/?task=${encodeURIComponent(task.id)}`}>{bn ? 'কাজের বিস্তারিত' : 'Task details'}</Link>
    </div>
  </li>
}

export default function TodayMailCard({ today, bn }: DayProps) {
  const tasks = useTaskStore(s => s.tasks)
  const lanes = useMemo(() => selectTodayMail(tasks, today), [tasks, today])
  const hasDue = lanes.reply.length > 0 || lanes.waiting.length > 0
  const hasTracked = tasks.some(t => waitingMailSource(t))
  const hasMore = lanes.reply.length > FOLLOW_UP_PREVIEW || lanes.waiting.length > FOLLOW_UP_PREVIEW
  const heading = useRef<HTMLHeadingElement>(null)
  const [notice, setNotice] = useState('')
  const [expanded, setExpanded] = useState(false)
  function onFinish(message: string) {
    setNotice(message)
    // The action's row leaves the queue. Keep keyboard focus in this card.
    heading.current?.focus()
  }
  return <section className="today-card today-mail" aria-labelledby="today-mail-heading">
    <div className="today-card-head">
      <h2 id="today-mail-heading" ref={heading} tabIndex={-1}><Mail size={19} aria-hidden="true" />{bn ? 'আজকের ডাক' : 'Today’s mail'}</h2>
      <Link className="today-link" href="/mail/" prefetch={false}>{bn ? 'ডাকঘর খুলুন' : 'Open Postroom'} <span aria-hidden="true">→</span></Link>
    </div>
    {hasTracked && <div className="today-mail-links"><Link className="today-link" href="/mail/?view=replies" prefetch={false}>{bn ? 'নতুন উত্তর দেখুন' : 'Review new replies'} <span aria-hidden="true">→</span></Link></div>}
    {!hasDue && <p className="today-empty">{bn ? 'আজ কোনো মেইল ফলো-আপ বাকি নেই।' : 'No mail follow-ups due.'}</p>}
    {hasDue && <div className="today-mail-lanes" id="today-mail-lanes">
      {(['reply', 'waiting'] as const).map(lane => <section key={lane} aria-labelledby={`today-mail-${lane}`}>
        <h3 id={`today-mail-${lane}`}>
          {lane === 'reply' ? <Reply size={17} aria-hidden="true" /> : <Clock3 size={17} aria-hidden="true" />}
          {lane === 'reply' ? (bn ? 'উত্তর দিতে হবে' : 'Needs reply') : (bn ? 'উত্তরের অপেক্ষায়' : 'Waiting for reply')}
          <span>{lanes[lane].length.toLocaleString(bn ? 'bn-BD' : 'en-BD')}</span>
        </h3>
        {lanes[lane].length ? <ol>{(expanded ? lanes[lane] : lanes[lane].slice(0, FOLLOW_UP_PREVIEW)).map(({ task, due }) => <MailRow key={task.id} task={task} due={due} today={today} bn={bn} onFinish={onFinish} />)}</ol> : <p className="today-empty">{bn ? 'কিছু বাকি নেই।' : 'Nothing due.'}</p>}
      </section>)}
    </div>}
    {hasMore && <button type="button" className="today-mail-btn today-mail-more" aria-expanded={expanded} aria-controls="today-mail-lanes" onClick={() => setExpanded(!expanded)}>
      {expanded ? (bn ? 'কম দেখুন' : 'Show fewer follow-ups') : (bn ? 'সব ফলো-আপ দেখুন' : 'Show all follow-ups')}
    </button>}
    <p className={notice ? 'today-status' : 'sr-only'} role="status">{notice}</p>
  </section>
}
