'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { MailAccount } from '@/lib/mail/gmailAuth'
import { getProtectedSenders } from '@/lib/mail/gmailCleaner'
import { changeMany, type BulkAction, type BulkResult } from '@/lib/mail/mailActions'
import type { MailRow } from '@/lib/mail/mailbox'
import { mailAddress, problem } from './mailFormat'

export type ActRow = Pick<MailRow, 'id' | 'labelIds' | 'from'>
export type Act = (action: BulkAction, rows: readonly ActRow[], onStart?: (ids: readonly string[]) => void) => Promise<BulkResult | null>
export type Toast = { id: number; text: string; warn: boolean; undo?: readonly ActRow[] }
export type Guard = { total: number; flagged: number; answer: (choice: 'all' | 'others' | null) => void }

const words: Record<BulkAction, [one: string, many: string, bn: string]> = {
  trash: ['Moved to Trash', 'moved to Trash', 'ট্র্যাশে সরানো হয়েছে'],
  undoTrash: ['Put back', 'put back', 'আগের জায়গায় ফেরানো হয়েছে'],
  restore: ['Restored from Trash', 'restored from Trash', 'ট্র্যাশ থেকে ফেরানো হয়েছে'],
  archive: ['Archived', 'archived', 'আর্কাইভ করা হয়েছে'],
  read: ['Marked as read', 'marked as read', 'পঠিত করা হয়েছে'],
  unread: ['Marked as unread', 'marked as unread', 'অপঠিত করা হয়েছে'],
  notSpam: ['Moved to Inbox', 'moved to Inbox', 'ইনবক্সে নেওয়া হয়েছে'],
}

/** Runs mailbox actions one after another and reports each result. Starred and protected letters are asked about first. */
export default function useMailActions(account: MailAccount, bn: boolean, refresh: () => void) {
  const [toast, setToast] = useState<Toast | null>(null), [guard, setGuard] = useState<Guard | null>(null)
  const queue = useRef<Promise<unknown>>(Promise.resolve()), serial = useRef(0), life = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController(); life.current = controller
    return () => controller.abort()
  }, [])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), toast.warn ? 14_000 : 9_000)
    return () => clearTimeout(timer)
  }, [toast])

  const say = useCallback((text: string, warn = false, undo?: readonly ActRow[]) => setToast({ id: ++serial.current, text, warn, undo }), [])
  const act = useCallback<Act>(async (action, chosen, onStart) => {
    let rows = chosen
    if (action === 'trash') {
      let guarded: Set<string>
      try { guarded = new Set(getProtectedSenders(account)) }
      catch (err) { say(problem(err, bn), true); return null }
      const special = (row: ActRow) => row.labelIds.includes('STARRED') || guarded.has(mailAddress(row.from))
      const flagged = rows.filter(special).length
      if (flagged) {
        const choice = await new Promise<'all' | 'others' | null>(answer => setGuard({ total: rows.length, flagged, answer }))
        setGuard(null)
        if (!choice) return null
        if (choice === 'others') rows = rows.filter(row => !special(row))
      }
    }
    const signal = life.current?.signal
    if (!rows.length || !signal || signal.aborted) return null
    onStart?.(rows.map(row => row.id))
    const run = queue.current.then(() => changeMany(account, rows, action, { signal }))
    queue.current = run.catch(() => undefined)
    try {
      const result = await run
      if (signal.aborted) return null
      const n = result.done.length, missed = result.failed.length, [one, many, bangla] = words[action]
      const fmt = (value: number) => value.toLocaleString(bn ? 'bn-BD' : 'en-GB')
      const good = !n ? '' : bn ? `${n > 1 ? `${fmt(n)}টি চিঠি ` : ''}${bangla}।` : n > 1 ? `${fmt(n)} messages ${many}.` : `${one}.`
      const bad = !missed ? '' : bn ? `${fmt(missed)}টি বদলানো যায়নি।` : `${fmt(missed)} could not be changed.`
      const done = new Set(result.done)
      say([good, bad, result.error ? problem(result.error, bn) : ''].filter(Boolean).join(' '), !!missed, action === 'trash' && n ? rows.filter(row => done.has(row.id)) : undefined)
      refresh()
      return result
    } catch (err) {
      if (!signal.aborted) { say(problem(err, bn), true); refresh() }
      return null
    }
  }, [account, bn, refresh, say])

  return { act, say, toast, dismiss: useCallback(() => setToast(null), []), guard }
}
