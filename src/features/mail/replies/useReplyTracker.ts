'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { gmailAuth, type MailAccount } from '@/lib/mail/gmailAuth'
import { GmailRequestError } from '@/lib/mail/gmailRequest'
import { useTaskStore } from '@/lib/store/taskStore'
import { waitingMailSource } from '../followUp'
import { checkWaitingReplies, currentReplyTask, enableReplyChecks, forgetReplyChecks, replyChecksEnabled, replyPreferenceKey, reviewReply, sameReplySource, type ReplyCheck, type ReplyMatch } from './replyTracker'
import type { ReplyCard, ReplyDecision } from './types'

function checkError(error: unknown, bn: boolean) {
  if (!navigator.onLine) return bn ? 'ইন্টারনেট নেই। আগের যাচাইয়ের ফল রাখা হয়েছে।' : 'You are offline. Previous check results have been kept.'
  if (error instanceof GmailRequestError && error.status === 429) return bn ? 'Gmail এখন অনুরোধ সীমিত করছে। কিছুক্ষণ পরে আবার যাচাই করুন।' : 'Gmail is limiting requests. Try checking again later.'
  return bn ? 'উত্তর যাচাই বা সেটিং সংরক্ষণ করা যায়নি। সংযোগ ও ডিভাইসের স্টোরেজ দেখে আবার চেষ্টা করুন।' : 'Could not check replies or save the setting. Check your connection and device storage, then try again.'
}

export default function useReplyTracker(account: MailAccount, bn: boolean) {
  const tasks = useTaskStore(s => s.tasks)
  const [enabled, setEnabled] = useState(false), [result, setResult] = useState<ReplyCheck | null>(null)
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const running = useRef<AbortController | null>(null)
  const queue = useMemo(() => {
    const waiting = new Map(tasks.flatMap(t => {
      const source = waitingMailSource(t,account.id)
      return source ? [[t.id,{ task:t,source }] as const] : []
    }))
    const cards = new Map<ReplyCard,ReplyMatch>()
    for (const match of result?.matches ?? []) {
      const row = waiting.get(match.taskId)
      if (!row || !sameReplySource(row.source,match.source)) continue
      const { id:taskId, title, dueDate } = row.task
      cards.set({taskId,title,dueDate,receivedAt:match.message.date,count:match.count,canFinish:useTaskStore.getState().canComplete(taskId)},match)
    }
    return { tracked:waiting.size, cards,
      unavailable:result?.unavailable.filter(t => { const row = waiting.get(t.taskId); return row && sameReplySource(row.source,t.source) }).length ?? 0 }
  }, [tasks,result,account.id])

  const cancel = useCallback(() => { running.current?.abort(); running.current = null; setBusy(false) }, [])
  const sync = useCallback(async () => {
    if (document.visibilityState === 'hidden' || running.current) return
    const c = new AbortController()
    try {
      gmailAuth.credential(account)
      const allowed = replyChecksEnabled(account)
      setEnabled(allowed)
      if (!allowed) { setResult(null); setError(''); return }
      if (!useTaskStore.persist.hasHydrated()) { setError(bn ? 'ডিভাইসের কাজের তালিকা খোলা যায়নি।' : 'Could not read the local task list.'); return }
      const waiting = useTaskStore.getState().tasks
      if (!waiting.some(t => waitingMailSource(t,account.id))) { setResult(null); setError(''); return }
      if (!navigator.onLine) throw new Error('Offline')
      running.current = c; setBusy(true); setError('')
      const checked = await checkWaitingReplies(account,waiting,c.signal)
      if (!c.signal.aborted) setResult(checked)
    } catch (e) { if (!c.signal.aborted && !(e instanceof DOMException && e.name === 'AbortError')) setError(checkError(e,bn)) }
    finally { if (running.current === c) { running.current = null; setBusy(false) } }
  }, [account,bn])

  useEffect(() => {
    let disposed = false, removeNative: (() => Promise<void>) | undefined
    const resume = () => { if (document.visibilityState === 'hidden') cancel(); else void sync() }
    const storage = (e: StorageEvent) => {
      if (e.key !== null && e.key !== replyPreferenceKey(account)) return
      cancel(); setResult(null); void sync()
    }
    void sync()
    const hydrated = useTaskStore.persist.onFinishHydration(() => void sync())
    document.addEventListener('visibilitychange',resume); window.addEventListener('online',resume); window.addEventListener('storage',storage)
    if (Capacitor.isNativePlatform()) void import('@capacitor/app').then(async ({ App }) => {
      if (disposed) return
      const listener = await App.addListener('appStateChange', ({isActive}) => { if (!disposed) { if (isActive) void sync(); else cancel() } })
      if (disposed) void listener.remove(); else removeNative = () => listener.remove()
    }).catch(() => { /* Browser visibility events still work. */ })
    return () => {
      disposed = true; hydrated(); if (removeNative) void removeNative()
      running.current?.abort(); running.current = null
      document.removeEventListener('visibilitychange',resume); window.removeEventListener('online',resume); window.removeEventListener('storage',storage)
    }
  }, [account,cancel,sync])

  function enable() {
    try { enableReplyChecks(account); setEnabled(true); void sync() } catch (e) { setError(checkError(e,bn)) }
  }
  function disable() {
    try { gmailAuth.credential(account); forgetReplyChecks(account); cancel(); setEnabled(false); setResult(null); setError('') }
    catch (e) { setError(checkError(e,bn)) }
  }
  function matchFor(card: ReplyCard) {
    const match = queue.cards.get(card)
    if (!match) throw new Error(bn ? 'উত্তরের তালিকা বদলেছে। আবার যাচাই করুন।' : 'The reply list changed. Check again before reviewing.')
    return match
  }
  function open(card: ReplyCard) {
    const match = matchFor(card)
    currentReplyTask(account,match,bn)
    return { id:match.message.id, expectedThread:match.source.threadId }
  }
  function decide(card: ReplyCard, decision: ReplyDecision) {
    if (running.current) throw new Error(bn ? 'যাচাই শেষ হলে আবার চেষ্টা করুন।' : 'Wait for the check to finish or cancel it before reviewing.')
    reviewReply(account,matchFor(card),decision,bn)
  }

  return { enabled, cards:[...queue.cards.keys()], tracked:queue.tracked, unavailable:queue.unavailable, checkedAt:result?.checkedAt ?? null,
    busy, error, enable, disable, sync, cancel, open, decide }
}
