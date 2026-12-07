import { gmailAuth, type MailAccount } from '@/lib/mail/gmailAuth'

let pending: { account: MailAccount; lease: AbortSignal; expires: number } | null = null

// Only an explicit user action can create this in-memory handoff. URLs carry no mail command or account.
export function queueSpamReview(account: MailAccount) {
  pending = { account, lease: gmailAuth.signalFor(account), expires: Date.now() + 30_000 }
}

export function spamReviewPending() {
  return pending !== null
}

export function takeSpamReview(account: MailAccount) {
  const request = pending
  pending = null
  if (!request) return 'none'
  if (request.lease.aborted || request.expires <= Date.now() || request.account.id !== account.id || request.account.email !== account.email) return 'expired'
  try { return gmailAuth.signalFor(account) === request.lease ? 'open' : 'expired' }
  catch { return 'expired' }
}
