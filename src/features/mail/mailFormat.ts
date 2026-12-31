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

/** Date heading for a run of messages in a list. */
export function mailDay(stamp: number | null, bn: boolean) {
  const date = new Date(stamp ?? NaN)
  if (!Number.isFinite(date.getTime())) return bn ? 'তারিখ নেই' : 'No date'
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((start(new Date()) - start(date)) / 86_400_000)
  if (days === 0) return bn ? 'আজ' : 'Today'
  if (days === 1) return bn ? 'গতকাল' : 'Yesterday'
  if (days > 1 && days < 7) return bn ? 'গত ৭ দিন' : 'Last 7 days'
  return new Intl.DateTimeFormat(bn ? 'bn-BD' : 'en-GB', { month: 'long', year: 'numeric' }).format(date)
}

/** Lowercase address of a From header, or '' when it does not hold exactly one. */
export function mailAddress(from: string) {
  const raw = from.trim(), address = (/^[^<>]*<([^<>]+)>$/.exec(raw)?.[1] ?? raw).trim().toLowerCase()
  return /^[^\s@<>]+@[^\s@<>]+$/.test(address) ? address : ''
}

export function senderTint(name: string) {
  let hash = 0
  for (const ch of name) hash = (hash * 31 + ch.codePointAt(0)!) % 9973
  return hash % 6
}

export function problem(err: unknown, bn: boolean) {
  if (err instanceof TypeError && typeof navigator !== 'undefined' && navigator.onLine === false) return bn ? 'ইন্টারনেট সংযোগ নেই। সংযোগ ফিরলে আবার চেষ্টা করুন।' : 'You are offline. Reconnect, then try again.'
  return err instanceof Error && err.message ? err.message : (bn ? 'কাজটি শেষ হয়নি। আবার চেষ্টা করুন।' : 'The request did not finish. Try again.')
}
