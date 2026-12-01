import type { MailSource, Task } from '@/app/(tabs)/tasks/types'
import { gmailAuth, type MailAccount } from '@/lib/mail/gmailAuth'
import { gmailGuard, GmailRequestError, GmailResponseTooLarge } from '@/lib/mail/gmailRequest'
import type { ReplyMessage } from '@/lib/mail/replyMetadata'
import { useTaskStore } from '@/lib/store/taskStore'
import { waitingMailSource } from '../followUp'
import type { ReplyDecision } from './types'

type Target = { taskId: string; source: MailSource }
export type ReplyMatch = Target & { message: {id: string; date: number}; count: number; lease: AbortSignal }
export type ReplyCheck = { matches: ReplyMatch[]; unavailable: Target[]; checkedAt: number }

export const replyPreferenceKey = (account: MailAccount) => `selfsync-gmail-replies-v1:${encodeURIComponent(account.id)}`
export const replyChecksEnabled = (account: MailAccount) => localStorage.getItem(replyPreferenceKey(account)) === '1'
export function forgetReplyChecks(account: MailAccount) {
  const key = replyPreferenceKey(account)
  localStorage.removeItem(key)
  if (localStorage.getItem(key) !== null) throw new Error('Could not turn off reply checks on this device.')
}
export function enableReplyChecks(account: MailAccount) {
  gmailAuth.credential(account)
  localStorage.setItem(replyPreferenceKey(account), '1')
  if (!replyChecksEnabled(account)) throw new Error('Could not save the reply checks setting.')
}

export function sameReplySource(a: MailSource, b: MailSource) {
  return a.accountId === b.accountId && a.threadId === b.threadId && a.messageId === b.messageId &&
    a.reviewedReply?.id === b.reviewedReply?.id && a.reviewedReply?.date === b.reviewedReply?.date
}

// The linked message and any later actual SENT message are baselines. Returning an
// acknowledged thread to waiting must not reopen mail already reviewed on this device.
export function findNewReplies(thread: ReplyMessage[], source: MailSource) {
  const ordered = [...thread].sort((a,b) => a.date - b.date)
  const anchor = ordered.findIndex(m => m.id === source.messageId)
  if (anchor === -1) return undefined
  let after = anchor
  for (let i = anchor + 1; i < ordered.length; i++) if (ordered[i].kind === 'sent') after = i
  const reviewed = source.reviewedReply
  if (reviewed && Number.isSafeInteger(reviewed.date)) {
    const exact = ordered.findIndex(m => m.id === reviewed.id && m.date === reviewed.date)
    if (exact >= 0) after = Math.max(after,exact)
    else while (ordered[after + 1]?.date <= reviewed.date) after++
  }
  let count = 0, newest: ReplyMessage | undefined
  for (let i = after + 1; i < ordered.length; i++) if (ordered[i].kind === 'reply') { newest = ordered[i]; count++ }
  return newest ? { message:{id:newest.id,date:newest.date}, count } : null
}

export async function checkWaitingReplies(account: MailAccount, tasks: Task[], signal: AbortSignal): Promise<ReplyCheck> {
  const { check, lease } = gmailGuard(account,signal)
  if (!replyChecksEnabled(account)) throw new Error('Reply checks are off for this mailbox.')
  const byThread = new Map<string, Target[]>()
  for (const task of tasks) {
    const source = waitingMailSource(task,account.id)
    if (!source) continue
    const target = {taskId:task.id,source}, group = byThread.get(source.threadId)
    if (group) group.push(target); else byThread.set(source.threadId,[target])
  }
  const matches: ReplyMatch[] = [], unavailable: Target[] = []
  const { readReplyThread, InvalidReplyThread } = await import('@/lib/mail/replyMetadata')
  const groups = [...byThread], run = new AbortController(), abort = () => run.abort()
  signal.addEventListener('abort',abort,{once:true})
  try {
    for (let i = 0; i < groups.length; i += 4) {
      check()
      await Promise.all(groups.slice(i,i+4).map(async ([id,targets]) => {
        let messages: ReplyMessage[]
        try { messages = await readReplyThread(account,id,run.signal) }
        catch (e) {
          check()
          if ((e instanceof GmailRequestError && e.status === 404) || e instanceof GmailResponseTooLarge || e instanceof InvalidReplyThread) { unavailable.push(...targets); return }
          throw e
        }
        check()
        for (const target of targets) {
          const match = findNewReplies(messages,target.source)
          if (match) matches.push({ ...target, ...match, lease }); else if (match === undefined) unavailable.push(target)
        }
      }))
    }
    check()
    if (!replyChecksEnabled(account)) throw new DOMException('Reply checks were turned off.', 'AbortError')
    matches.sort((a,b) => b.message.date - a.message.date || a.taskId.localeCompare(b.taskId))
    return { matches, unavailable, checkedAt: Date.now() }
  } finally { abort(); signal.removeEventListener('abort',abort) }
}

export function currentReplyTask(account: MailAccount, match: ReplyMatch, bn: boolean) {
  const lease = gmailAuth.signalFor(account), store = useTaskStore.getState(), task = store.tasks.find(t => t.id === match.taskId)
  const source = task && waitingMailSource(task,account.id)
  if (lease.aborted || lease !== match.lease || !replyChecksEnabled(account) || !useTaskStore.persist.hasHydrated() || !task?.mailFollowUp || !source || !sameReplySource(source,match.source)) {
    throw new Error(bn ? 'ফলো-আপটি বদলে গেছে। উত্তর আবার যাচাই করুন।' : 'This follow-up changed. Check for replies again.')
  }
  return { store, task, followUp: task.mailFollowUp, source }
}

export function reviewReply(account: MailAccount, match: ReplyMatch, decision: ReplyDecision, bn: boolean) {
  const { store, task, followUp, source } = currentReplyTask(account,match,bn)
  if (decision === 'done' && !store.canComplete(task.id)) throw new Error(bn ? 'আগে নির্ভরশীল কাজটি শেষ করুন।' : 'Finish the required task first.')
  store.updateTask(task.id, {
    ...(decision === 'done' && { completed: true }),
    mailFollowUp: {...followUp,lane:decision === 'reply' ? 'reply' : 'waiting',source:{ ...source,reviewedReply:match.message }},
  })
}
