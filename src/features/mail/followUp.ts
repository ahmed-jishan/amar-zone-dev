import { type MailAccount, gmailAuth } from '@/lib/mail/gmailAuth'
import { localDayKey } from '@/lib/utils/helpers'

export async function saveMailFollowUp(account: MailAccount, input: string, due: string, signal: AbortSignal, bn: boolean) {
  const title = input.replace(/[\r\n\t]+/g, ' ').trim()
  if (!title || title.length > 120 || (due && (!/^\d{4}-\d{2}-\d{2}$/.test(due) || localDayKey(due) !== due))) {
    throw new Error(bn ? 'একটি ছোট কাজের নাম ও সঠিক তারিখ দিন।' : 'Enter a short task title and a valid calendar date.')
  }
  const lease = gmailAuth.signalFor(account)
  const { useTaskStore } = await import('@/lib/store/taskStore')
  if (signal.aborted || lease.aborted) throw new DOMException('Message closed or mailbox switched.', 'AbortError')
  gmailAuth.credential(account)
  if (!useTaskStore.persist.hasHydrated()) throw new Error(bn ? 'স্থানীয় কাজের তালিকা পড়া যাচ্ছে না। কাজটি সংরক্ষণ হয়নি।' : 'Local tasks are unavailable; no task was saved.')
  useTaskStore.getState().addTask({ title, dueDate: due || undefined, status: 'inbox', completed: false, recurring: 'none', priority: 'medium', category: 'personal' })
}
