'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { gmailAuth, type MailAccount } from '@/lib/mail/gmailAuth'
import { GmailRequestError } from '@/lib/mail/gmailRequest'
import { jobCards, type JobBook } from './applications'
import { enableJobs, eraseJobs, jobStorageKey, readJobs, syncJobs } from './jobStore'

function issue(error: unknown, bn: boolean) {
  if (error instanceof GmailRequestError && error.status === 429) return bn ? 'Gmail আপাতত সীমা দিয়েছে। কিছুক্ষণ পরে আবার সিঙ্ক করুন।' : 'Gmail is rate limiting this mailbox. Try syncing later.'
  if (navigator.onLine === false) return bn ? 'ইন্টারনেট নেই। আগের ফলাফল রাখা আছে।' : 'You are offline. Previous results are kept.'
  if (error instanceof Error && !bn) return error.message
  return bn ? 'ট্র্যাকার আপডেট হয়নি। সংযোগ ও ডিভাইসের স্টোরেজ দেখে আবার চেষ্টা করুন।' : 'The tracker was not updated. Check the connection and device storage.'
}

export default function useJobTracker(account: MailAccount, bn: boolean) {
  const [book, setBook] = useState<JobBook | null>(null), [busy, setBusy] = useState(false), [progress, setProgress] = useState(0), [error, setError] = useState('')
  const running = useRef<AbortController | null>(null)
  const cards = useMemo(() => jobCards(book), [book])
  const cancel = useCallback(() => { running.current?.abort(); running.current = null; setBusy(false) }, [])
  const sync = useCallback(async () => {
    if (running.current || document.visibilityState === 'hidden') return
    const c = new AbortController()
    try {
      const start = readJobs(account)
      setBook(start)
      if (!start?.enabled) return
      if (navigator.onLine === false) throw new Error('Offline')
      running.current = c; setBusy(true); setProgress(0); setError('')
      const result = await syncJobs(account, c.signal, n => { if (!c.signal.aborted) setProgress(n) })
      if (!c.signal.aborted) setBook(result)
    } catch (e) { if (!c.signal.aborted) setError(issue(e,bn)) }
    finally { if (running.current === c) { running.current = null; setBusy(false) } }
  }, [account,bn])

  useEffect(() => {
    let disposed = false, removeNative: (() => Promise<void>) | undefined
    const visible = () => { if (document.visibilityState === 'hidden') cancel(); else void sync() }
    const changed = (event: StorageEvent) => {
      if (event.key !== null && event.key !== jobStorageKey(account)) return
      cancel()
      try { setBook(readJobs(account)); setError('') } catch (e) { setBook(null); setError(issue(e,bn)) }
    }
    void sync()
    document.addEventListener('visibilitychange',visible); window.addEventListener('online',visible); window.addEventListener('storage',changed)
    if (Capacitor.isNativePlatform()) void import('@capacitor/app').then(async ({ App }) => {
      if (disposed) return
      const listener = await App.addListener('appStateChange', ({isActive}) => { if (!disposed) { if (isActive) void sync(); else cancel() } })
      if (disposed) void listener.remove(); else removeNative = () => listener.remove()
    }).catch(() => { /* Browser visibility events remain available. */ })
    return () => {
      disposed = true; if (removeNative) void removeNative()
      running.current?.abort(); running.current = null
      document.removeEventListener('visibilitychange',visible); window.removeEventListener('online',visible); window.removeEventListener('storage',changed)
    }
  }, [account,bn,cancel,sync])

  function enable() {
    try { setBook(enableJobs(account)); void sync() } catch (e) { setError(issue(e,bn)) }
  }
  function disable() {
    cancel()
    try { gmailAuth.credential(account); eraseJobs(account); setBook(null); setProgress(0); setError('') } catch (e) { setError(issue(e,bn)) }
  }
  return { enabled:book?.enabled ?? false, lastSync:book?.lastSync ?? null, cards, busy, progress, error, setBook, setError, sync, cancel, enable, disable }
}
