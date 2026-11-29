import type { MailRow } from '@/lib/mail/mailbox'

export function correspondent(value: string, bn: boolean) {
  const raw = value.trim()
  const pair = /^(.*?)\s*<([^<>]+)>$/.exec(raw)
  return pair?.[1].replace(/^"|"$/g, '').trim() || pair?.[2] || raw || (bn ? 'অজানা ঠিকানা' : 'Unknown address')
}

export function subjectLine(subject: string, bn: boolean) {
  return subject.trim() || (bn ? '(বিষয় নেই)' : '(No subject)')
}

export function mailDate(stamp: number | null, bn: boolean, full = false) {
  if (stamp === null || !Number.isFinite(stamp)) return ''
  const date = new Date(stamp)
  if (!Number.isFinite(date.getTime())) return ''
  const today = new Date()
  const style: Intl.DateTimeFormatOptions = full ? { dateStyle: 'medium', timeStyle: 'short' }
    : today.toDateString() === date.toDateString() ? { hour: 'numeric', minute: '2-digit' }
    : { month: 'short', day: 'numeric', ...(today.getFullYear() !== date.getFullYear() ? { year: 'numeric' } : {}) }
  return new Intl.DateTimeFormat(bn ? 'bn-BD' : 'en-GB', style).format(date)
}

export function cleanable(row: Pick<MailRow, 'labelIds'>) {
  return !row.labelIds.some(label => ['STARRED', 'IMPORTANT', 'DRAFT', 'SENT', 'TRASH'].includes(label))
}

export function problem(err: unknown, bn: boolean) {
  if (err instanceof TypeError && typeof navigator !== 'undefined' && navigator.onLine === false) return bn ? 'ইন্টারনেট সংযোগ নেই। সংযোগ ফিরলে আবার চেষ্টা করুন।' : 'You are offline. Reconnect, then try again.'
  return err instanceof Error && err.message ? err.message : (bn ? 'কাজটি শেষ হয়নি। আবার চেষ্টা করুন।' : 'The request did not finish. Try again.')
}
