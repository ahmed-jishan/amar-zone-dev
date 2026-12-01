import type { MailFollowUp, Task, TaskReminder } from '@/app/(tabs)/tasks/types'
import { gmailAuth, type MailAccount } from '@/lib/mail/gmailAuth'
import type { MailDetail } from '@/lib/mail/mailbox'
import { useTaskStore } from '@/lib/store/taskStore'
import { generateId, localDayKey, todayISO } from '@/lib/utils/helpers'

export type FollowUpDraft = {
  kind: 'follow' | 'later' | 'bill'; title: string; due: string; time: string
  lane: MailFollowUp['lane']; keepLink: boolean; editId?: string
}

export function linkedFollowUp(tasks: Task[], accountId: string, mail: Pick<MailDetail, 'id' | 'threadId'>) {
  return tasks.find(task => {
    const source = task.mailFollowUp?.source
    return task.status !== 'archived' && source?.accountId === accountId &&
      (source.messageId === mail.id || (!!mail.threadId && source.threadId === mail.threadId))
  })
}

export function waitingMailSource(task: Task, accountId?: string) {
  const source = task.mailFollowUp?.source
  if (task.completed || task.status === 'completed' || task.status === 'archived' || task.mailFollowUp?.lane !== 'waiting' ||
    !source || ![source.threadId,source.messageId,source.accountId].every(v => typeof v === 'string' && v) || (accountId !== undefined && source.accountId !== accountId)) return
  return source
}

const calendarDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && localDayKey(day) === day
export const reminderTime = (instant: string) => {
  const date = new Date(instant)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

export function reminderFor(day: string, time: string, bn: boolean, id = generateId()): TaskReminder {
  const at = new Date(`${day}T${time}:00`)
  if (!calendarDay(day) || !/^\d{2}:\d{2}$/.test(time) || !(at.getTime() > Date.now()) || localDayKey(at) !== day || reminderTime(at.toISOString()) !== time) {
    throw new Error(bn ? 'রিমাইন্ডারের জন্য ভবিষ্যতের একটি বৈধ স্থানীয় তারিখ ও সময় দিন।' : 'Choose a future reminder date and time in your local time zone.')
  }
  return { id, remindAt: at.toISOString(), triggered: false }
}

export function snoozeMailFollowUp(taskId: string, day: string, bn: boolean) {
  if (!calendarDay(day) || day <= todayISO()) throw new Error(bn ? 'আজকের পরের একটি তারিখ দিন।' : 'Choose a day after today.')
  const store = useTaskStore.getState(), task = store.tasks.find(t => t.id === taskId)
  if (!task?.mailFollowUp || task.completed || task.status === 'completed' || task.status === 'archived') {
    throw new Error(bn ? 'ফলো-আপটি আর সক্রিয় নেই।' : 'This follow-up is no longer active.')
  }
  const alarm = task.reminders.find(r => r.id === task.mailFollowUp!.reminderId)
  store.updateTask(taskId, { dueDate: day, ...(alarm && { reminders: task.reminders.map(r => r === alarm ? reminderFor(day, reminderTime(r.remindAt), bn, r.id) : r) }) })
}

export async function saveMailFollowUp(account: MailAccount, mail: MailDetail, draft: FollowUpDraft, signal: AbortSignal, bn: boolean) {
  const title = draft.title.replace(/[\r\n\t]+/g, ' ').trim(), due = draft.due
  if (!title || title.length > 120 || (due && !calendarDay(due)) || (!due && draft.kind !== 'follow') || !['reply', 'waiting'].includes(draft.lane)) {
    throw new Error(bn ? 'একটি ছোট কাজের নাম ও সঠিক তারিখ দিন।' : 'Enter a short task title and a valid calendar date.')
  }
  if (draft.kind === 'later' && due <= todayISO()) throw new Error(bn ? 'আজকের পরের একটি তারিখ দিন।' : 'Choose a day after today.')
  if (draft.kind === 'bill' && !draft.time) throw new Error(bn ? 'বিলের রিমাইন্ডারের সময় দিন।' : 'Choose a time for the bill reminder.')
  const lease = gmailAuth.signalFor(account)
  const { isCurrentMailDetail } = await import('@/lib/mail/mailbox')
  if (signal.aborted || lease.aborted || !isCurrentMailDetail(account, mail)) throw new DOMException('Message closed or mailbox switched.', 'AbortError')
  if (!useTaskStore.persist.hasHydrated()) throw new Error(bn ? 'স্থানীয় কাজের তালিকা পড়া যাচ্ছে না। কাজটি সংরক্ষণ হয়নি।' : 'Local tasks are unavailable; no task was saved.')
  const store = useTaskStore.getState(), linked = linkedFollowUp(store.tasks, account.id, mail)
  if (!draft.editId && linked) return linked.id
  const existing = draft.editId ? store.tasks.find(t => t.id === draft.editId) : undefined
  if (draft.editId && (!existing?.mailFollowUp || existing.completed || existing.status === 'completed' || existing.status === 'archived' || (existing.mailFollowUp.source && linked !== existing))) {
    throw new Error(bn ? 'ফলো-আপটি বদলে গেছে। আবার খুলুন।' : 'This follow-up changed. Open it again before editing.')
  }
  const oldId = existing?.mailFollowUp?.reminderId
  const reminder = draft.time ? reminderFor(due, draft.time, bn, oldId) : undefined
  const previousSource = existing?.mailFollowUp?.source
  const reviewedReply = previousSource?.accountId === account.id && previousSource.threadId === mail.threadId ? previousSource.reviewedReply : undefined
  const mailFollowUp: MailFollowUp = { lane: draft.lane,
    ...(draft.keepLink && { source: { accountId: account.id, messageId: mail.id, threadId: mail.threadId, ...(reviewedReply && { reviewedReply }) } }),
    ...(reminder && { reminderId: reminder.id }) }
  const reminders = (existing?.reminders ?? []).filter(r => r.id !== oldId)
  if (reminder) reminders.push(reminder)
  const changes = { title, dueDate: due || undefined, mailFollowUp, reminders, category: draft.kind === 'bill' ? 'finance' as const : existing?.category ?? 'personal' }
  if (existing) { store.updateTask(existing.id, changes); return existing.id }
  return store.addTask({ ...changes, completed: false, status: 'inbox', recurring: 'none', priority: 'medium' })
}
