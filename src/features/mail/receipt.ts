import { gmailAuth, type MailAccount } from '@/lib/mail/gmailAuth'
import { isCurrentMailDetail, type MailDetail } from '@/lib/mail/mailbox'
import { EXPENSE_CATEGORIES } from '@/features/money/constants'
import { parseMoneyInput, validDate, type MoneyResult } from '@/features/money/ledger'
import { useMoneyStore } from '@/features/money/store/moneyStore'
import { todayISO } from '@/lib/utils/helpers'

export type ReceiptDraft = {
  amount: string; currency: string; date: string; walletId: string; category: string; paid: boolean
}

// Never infer a charge from the delivery date, subject, an invoice total, or a partial message.
export function receiptHints({ body, truncated }: Pick<MailDetail, 'body' | 'truncated'>) {
  const hints = { amount: '', currency: '', date: '' }
  if (truncated || /^[ \t]*>|^-+[ \t]*(?:forwarded|original) message|^on .+ wrote:|\b(?:unpaid|not paid|pending|declined|failed|refund(?:ed)?|reversed|void(?:ed)?|cancelled|canceled)\b|অপরিশোধিত|ফেরত|বাতিল/im.test(body)) return hints
  const totals: string[] = [], dates: string[] = []
  for (const line of body.split('\n')) {
    const text = line.trim().replace(/[০-৯]/g, digit => String(digit.charCodeAt(0) - 0x09e6))
    const total = /^(?:(?:amount paid|total paid|paid amount|পরিশোধিত মোট|মোট পরিশোধ|পরিশোধিত অর্থ|পরিশোধিত পরিমাণ)(?:\s*:\s*|\s+)|paid\s*:\s*)(.*)$/i.exec(text)
    const date = /^(?:payment date|date paid|paid on|পরিশোধের তারিখ|পেমেন্টের তারিখ)(?:\s*:\s*|\s+)(.*)$/i.exec(text)
    if (total) totals.push(total[1])
    if (date) dates.push(date[1])
  }
  if (totals.length === 1) {
    const match = /^(?:(BDT|USD|EUR|GBP|INR|CAD|AUD|৳)\s*([\d.]+)|([\d.]+)\s*(BDT|USD|EUR|GBP|INR|CAD|AUD|৳))$/.exec(totals[0])
    if (match) {
      const amount = match[2] || match[3], currency = match[1] || match[4]
      if (parseMoneyInput(amount) > 0) { hints.amount = amount; hints.currency = currency === '৳' ? 'BDT' : currency }
    }
  }
  if (dates.length === 1 && validDate(dates[0]) && dates[0] <= todayISO()) hints.date = dates[0]
  return hints
}

// Only the canonical account object and opaque message ID participate. No receipt index on disk or in backups.
const recorded = new WeakMap<MailAccount, Set<string>>()

export function openReceiptReview(account: MailAccount, mail: MailDetail, signal: AbortSignal) {
  const owner = gmailAuth.current()
  if (!owner || signal.aborted) return null
  let lease: AbortSignal
  try { lease = gmailAuth.signalFor(account) } catch { return null }
  if (!isCurrentMailDetail(account, mail)) return null
  const alreadyRecorded = () => recorded.get(owner)?.has(mail.id) === true

  const save = (draft: ReceiptDraft, bn: boolean): MoneyResult => {
    if (signal.aborted || lease.aborted || !isCurrentMailDetail(account, mail)) return bn ? 'সক্রিয় মেইলবক্সে চিঠিটি আবার খুলুন।' : 'Reopen this message in the active mailbox.'
    if (alreadyRecorded()) return bn ? 'এই রসিদ থেকে খরচ ইতিমধ্যে সংরক্ষিত হয়েছে।' : 'An expense has already been recorded from this receipt.'
    if (draft.paid !== true) return bn ? 'আগেই টাকা পরিশোধ করেছেন কি না নিশ্চিত করুন।' : 'Confirm that you have already paid.'
    if (!useMoneyStore.persist.hasHydrated()) return bn ? 'Money পড়া যায়নি। খরচ যোগ হয়নি।' : 'Local Money data is unavailable. No expense was added.'
    const money = useMoneyStore.getState(), amount = parseMoneyInput(draft.amount)
    if (!(amount > 0)) return bn ? 'শূন্যের চেয়ে বেশি পরিমাণ দিন, দশমিকের পর সর্বোচ্চ দুই ঘর।' : 'Enter a positive amount with at most two decimal places.'
    if (!validDate(draft.date) || draft.date > todayISO()) return bn ? 'পরিশোধের তারিখ আজ বা তার আগের হতে হবে।' : 'Choose a valid payment date no later than today.'
    const wallet = money.wallets.find(w => w.id === draft.walletId)
    if (!wallet || !/^[A-Z]{3}$/.test(draft.currency) || wallet.currency !== draft.currency) return bn ? 'যে মুদ্রায় পরিশোধ করেছেন সেই মুদ্রার ওয়ালেট বেছে নিন।' : 'Choose a wallet in the payment currency.'
    const category = EXPENSE_CATEGORIES.find(c => c === draft.category)
    if (!category) return bn ? 'খরচের একটি বিভাগ বেছে নিন।' : 'Choose an expense category.'

    const ids = recorded.get(owner) ?? new Set<string>()
    recorded.set(owner, ids); ids.add(mail.id) // Also guard a second submit during synchronous store notifications.
    let committed = false
    try {
      const reason = money.addTransaction({ type: 'expense', amount, date: draft.date, category, walletId: wallet.id, isRecurring: false })
      committed = reason === null
      if (!reason || !bn) return reason
      return reason.startsWith('Insufficient funds') ? 'এই ওয়ালেটে পর্যাপ্ত টাকা নেই। Money-তে ব্যালেন্স যাচাই করুন।'
        : 'খরচ সংরক্ষণের নিশ্চয়তা পাওয়া যায়নি। আবার চেষ্টা করার আগে Money যাচাই করুন।'
    } finally { if (!committed) ids.delete(mail.id) }
  }
  return { hints: receiptHints(mail), lease, alreadyRecorded, save }
}
