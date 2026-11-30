'use client'

import { useEffect, useRef, useState } from 'react'
import type { Task } from '@/app/(tabs)/tasks/types'
import type { MailAccount } from '@/lib/mail/gmailAuth'
import type { MailDetail } from '@/lib/mail/mailbox'
import { offsetDay, todayISO } from '@/lib/utils/helpers'
import { reminderTime, saveMailFollowUp, type FollowUpDraft } from './followUp'
import { problem, subjectLine } from './mailFormat'

export default function MailFollowUpForm({ account, mail, task, kind, bn, onSave, onClose }: {
  account: MailAccount; mail: MailDetail; task?: Task; kind: FollowUpDraft['kind']; bn: boolean
  onSave: (id: string) => void; onClose: () => void
}) {
  const bill = kind === 'bill', later = kind === 'later', today = todayISO(), tomorrow = offsetDay(today, 1)
  const [title, setTitle] = useState(() => task?.title ?? `${bill ? (bn ? 'বিল পরিশোধ: ' : 'Pay bill: ') : ''}${subjectLine(mail.subject, bn)}`.slice(0, 120))
  const [due, setDue] = useState(later ? tomorrow : task?.dueDate || (bill ? tomorrow : today))
  const [lane, setLane] = useState<FollowUpDraft['lane']>(task?.mailFollowUp?.lane ?? (!bill && mail.labelIds.includes('SENT') ? 'waiting' : 'reply'))
  const [time, setTime] = useState(() => {
    const alarm = task?.reminders.find(r => r.id === task.mailFollowUp?.reminderId)
    return alarm ? reminderTime(alarm.remindAt) : bill ? '09:00' : ''
  })
  const [keepLink, setKeepLink] = useState(!!task?.mailFollowUp?.source)
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const live = useRef<AbortController | null>(null), saving = useRef(false)
  useEffect(() => { const c = new AbortController(); live.current = c; return () => c.abort() }, [])

  async function save() {
    const c = live.current
    if (!c || c.signal.aborted || saving.current) return
    saving.current = true; setBusy(true); setError('')
    try {
      const id = await saveMailFollowUp(account, mail, { kind, title, due, lane, time, keepLink, editId: task?.id }, c.signal, bn)
      if (!c.signal.aborted) onSave(id)
    } catch (err) { if (!c.signal.aborted) setError(problem(err, bn)) }
    finally { saving.current = false; if (!c.signal.aborted) setBusy(false) }
  }
  return <form className="post-follow" onSubmit={e => { e.preventDefault(); void save() }}>
    <h4>{bill ? (bn ? 'অপরিশোধিত বিলের রিমাইন্ডার' : 'Unpaid bill reminder') : later ? (bn ? 'পরে মনে করান' : 'Remind me later') : (bn ? 'চিঠি থেকে ফলো-আপ' : 'Make a follow-up')}</h4>
    {bill && <p className="post-smallprint">{bn ? 'এটি পরিশোধের কাজ তৈরি করবে। Money-তে কোনো খরচ যোগ হবে না।' : 'This is a task to pay the bill, not an expense in Money.'}</p>}
    <label>{bn ? 'কাজের নাম' : 'Task title'}<input required maxLength={120} value={title} onChange={e => setTitle(e.target.value)} /></label>
    <label>{bn ? 'আজকের ডাকের তালিকা' : 'Today’s mail list'}<select value={lane} onChange={e => setLane(e.target.value === 'waiting' ? 'waiting' : 'reply')}>
      <option value="reply">{bn ? 'আমার উত্তর বাকি' : 'My reply is due'}</option><option value="waiting">{bn ? 'উত্তরের অপেক্ষায়' : 'Waiting for a reply'}</option>
    </select></label>
    <div className="post-follow-dates"><label>{bn ? 'কাজের তারিখ' : 'Due date'}<input type="date" required={bill || later || !!time} min={later ? tomorrow : bill ? today : undefined} value={due} onChange={e => setDue(e.target.value)} /></label>
      <label>{bn ? `মনে করানোর সময়${bill ? '' : ' (ঐচ্ছিক)'}` : `Reminder time${bill ? '' : ' (optional)'}`}<input type="time" required={bill} value={time} onChange={e => setTime(e.target.value)} /></label></div>
    <label className="post-link-choice"><input type="checkbox" checked={keepLink} onChange={e => setKeepLink(e.target.checked)} />{bn ? 'এই ডিভাইসে কথোপকথনের লিংক রাখুন' : 'Keep a conversation link on this device'}</label>
    <p className="post-smallprint">{bn ? 'লিংক রাখলে একই মেইল আবার খুলে এই কাজটি পাবেন। চিঠির লেখা বা ঠিকানা কপি হয় না। আপনার বেছে নেওয়া কাজ ও সময় ব্যাকআপে থাকতে পারে, Gmail লিংক নয়।' : 'With a link, reopening this conversation finds the same task. No body or address is copied. Your chosen task and time can go in backups; the Gmail link cannot.'}</p>
    {time && <p className="post-smallprint">{bn ? 'ডিভাইসে অ্যালার্ট পেতে নোটিফিকেশনের অনুমতি ও সেটিংস প্রযোজ্য।' : 'Device alerts depend on notification permissions and settings.'}</p>}
    {error && <p role="alert" className="post-notice post-notice--error">{error}</p>}
    <div className="post-tool-row"><button className="post-btn post-btn--ink" type="submit" disabled={busy || !title.trim()}>{bill ? (bn ? 'বিলের রিমাইন্ডার রাখুন' : 'Save bill reminder') : later ? (bn ? 'নতুন তারিখ রাখুন' : 'Save for later') : (bn ? 'ফলো-আপ রাখুন' : 'Save follow-up task')}</button>
      <button type="button" className="post-btn" onClick={onClose}>{bn ? 'বাতিল' : 'Cancel'}</button></div>
  </form>
}
