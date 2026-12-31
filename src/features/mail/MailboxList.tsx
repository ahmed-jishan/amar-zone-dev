'use client'

import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { Archive, ArchiveRestore, ArrowLeft, ArrowRight, Check, Inbox, ListFilter, Mail, MailOpen, RefreshCw, Search, Star, Trash2, X } from 'lucide-react'
import { gmailAuth, type MailAccount } from '@/lib/mail/gmailAuth'
import type { BulkAction } from '@/lib/mail/mailActions'
import { changeMail, listMailbox, type MailFolder, type MailRow } from '@/lib/mail/mailbox'
import { correspondent, mailDate, mailDay, problem, senderTint, subjectLine } from './mailFormat'
import type { PurgeRequest } from './PurgeDialog'
import type { Act } from './useMailActions'

type Page = { key: string; cursor: string | undefined; rows: readonly MailRow[]; next: string | null; error: string }
export type MailHeading = Pick<MailRow, 'id' | 'from' | 'subject'>

const selectable = (row: MailRow) => !row.labelIds.includes('DRAFT')
const HOLD_MS = 450

export default function MailboxList({ account, bn, folder, query, unread, revision, purged, act, onSearch, onUnread, onOpen, onPurge }: {
  account: MailAccount; bn: boolean; folder: MailFolder; query: string; unread: boolean; revision: number; purged: ReadonlySet<string>
  act: Act; onSearch: (query: string) => void; onUnread: () => void; onOpen: (message: MailHeading) => void; onPurge: (request: PurgeRequest) => void
}) {
  const [text, setText] = useState(query), [cursors, setCursors] = useState<(string | undefined)[]>([undefined])
  const [page, setPage] = useState<Page | null>(null), [reload, setReload] = useState(0)
  // Picks hold whole rows, so a selection can span pages.
  const [picked, setPicked] = useState<ReadonlyMap<string, MailRow>>(() => new Map()), [feedback, setFeedback] = useState('')
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(() => new Set())
  const [starring, setStarring] = useState<string | null>(null)
  const writing = useRef(false), alive = useRef(false), acting = useRef(0), list = useRef<HTMLUListElement>(null)
  const hold = useRef<{ timer?: ReturnType<typeof setTimeout>; fired: boolean }>({ fired: false })
  const cursor = cursors[cursors.length - 1]
  const key = JSON.stringify([folder, query, unread, cursor, revision, reload])
  // The same page stays on screen while it refreshes. Another page or folder never does.
  const data = page && page.cursor === cursor ? page : null, refreshing = !!data && data.key !== key
  const rows = (data?.rows || []).filter(row => !leaving.has(row.id) && !purged.has(row.id))
  const pickable = rows.filter(selectable), pickedHere = pickable.filter(row => picked.has(row.id)).length
  const chosen = [...picked.values()].filter(row => !purged.has(row.id)), selecting = chosen.length > 0
  const trash = folder === 'trash'
  const count = (n: number) => n.toLocaleString(bn ? 'bn-BD' : 'en-GB')
  const messages = (n: number) => bn ? `${count(n)}টি চিঠি` : `${count(n)} ${n === 1 ? 'message' : 'messages'}`

  useEffect(() => { alive.current = true; const h = hold.current; return () => { alive.current = false; clearTimeout(h.timer) } }, [])
  useEffect(() => {
    const controller = new AbortController()
    setFeedback('')
    void listMailbox(account, { folder, query, unreadOnly: unread, pageToken: cursor, signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return
      if (!result.rows.length && !result.nextPageToken && cursors.length > 1) { setCursors(p => p.slice(0, -1)); return } // Everything here was just deleted.
      const repeated = !!result.nextPageToken && cursors.includes(result.nextPageToken)
      setPage({ key, cursor, rows: result.rows, next: repeated ? null : result.nextPageToken, error: '' })
      if (!acting.current) setLeaving(new Set())
      if (repeated) setFeedback(bn ? 'Gmail একই পৃষ্ঠা ফেরত দিয়েছে। পরের পৃষ্ঠায় যাওয়ার আগে রিফ্রেশ করুন।' : 'Gmail repeated a page token. Refresh before paging further.')
    }).catch(err => {
      if (!controller.signal.aborted) setPage({ key, cursor, rows: [], next: null, error: problem(err, bn) })
    })
    return () => controller.abort()
  }, [account, bn, cursor, cursors, folder, key, query, unread])
  useEffect(() => {
    if (!selecting) return
    const back = (event: Event) => { if (document.querySelector('dialog[open]')) return; event.preventDefault(); setPicked(new Map()) }
    window.addEventListener('selfsync:back', back)
    return () => window.removeEventListener('selfsync:back', back)
  }, [selecting])

  function pick(row: MailRow, on = !picked.has(row.id)) {
    setPicked(prev => { const next = new Map(prev); if (on) next.set(row.id, row); else next.delete(row.id); return next })
  }

  async function run(action: BulkAction, targets: readonly MailRow[]) {
    const leaves = action === 'archive' ? folder === 'inbox' : action !== 'read' && action !== 'unread'
    let started: readonly string[] = []
    acting.current++
    try {
      const result = await act(action, targets, ids => {
        started = ids
        if (leaves) {
          setLeaving(prev => new Set([...prev, ...ids]))
          requestAnimationFrame(() => { if (document.activeElement === document.body) list.current?.focus({ preventScroll: true }) })
        }
        setPicked(prev => { const next = new Map(prev); ids.forEach(id => next.delete(id)); return next })
      })
      const back = result ? result.failed : started
      if (alive.current && back.length) setLeaving(prev => { const next = new Set(prev); back.forEach(id => next.delete(id)); return next })
    } finally { acting.current-- }
  }

  function purge(targets: readonly MailRow[]) {
    onPurge({ ids: targets.map(row => row.id), subject: targets.length === 1 ? targets[0].subject : undefined })
  }

  async function star(row: MailRow) {
    if (writing.current) return
    writing.current = true; setStarring(row.id); setFeedback('')
    try {
      const lease = gmailAuth.signalFor(account)
      const labels = await changeMail(account, row.id, row.labelIds.includes('STARRED') ? 'unstar' : 'star', { signal: lease })
      if (!alive.current || lease.aborted) return
      setPage(prev => prev && { ...prev, rows: prev.rows.flatMap(item => item.id !== row.id ? [item]
        : folder === 'starred' && !labels.includes('STARRED') ? [] : [{ ...item, labelIds: labels }]) })
      setPicked(prev => prev.has(row.id) ? new Map(prev).set(row.id, { ...row, labelIds: labels }) : prev)
    } catch (err) { if (alive.current) setFeedback(problem(err, bn)) }
    finally { writing.current = false; if (alive.current) setStarring(null) }
  }

  // Touch: hold to start selecting, then tap to add more. A mouse, keyboard or screen reader always opens the letter.
  function press(event: PointerEvent, row: MailRow) {
    clearTimeout(hold.current.timer); hold.current.fired = false
    if (event.pointerType !== 'touch' || !selectable(row)) return
    hold.current.timer = setTimeout(() => { hold.current.fired = true; navigator.vibrate?.(12); pick(row) }, HOLD_MS)
  }
  const release = () => clearTimeout(hold.current.timer)
  function tap(event: MouseEvent, row: MailRow) {
    release()
    if (hold.current.fired) { hold.current.fired = false; return }
    if (selecting && selectable(row) && (event.nativeEvent as globalThis.PointerEvent).pointerType === 'touch') pick(row)
    else onOpen({ id: row.id, from: row.from, subject: row.subject })
  }

  const anyUnread = chosen.some(row => row.labelIds.includes('UNREAD')), inInbox = chosen.filter(row => row.labelIds.includes('INBOX'))
  const tool = (label: string, short: string, Icon: typeof Archive, onClick: () => void, tone = '') =>
    <button type="button" className={`post-bulk ${tone}`} aria-label={label} title={label} onClick={onClick}><Icon size={18} aria-hidden="true" /><span aria-hidden="true">{short}</span></button>
  let day = ''

  return <div className="post-list-area">
    <form className="post-search" role="search" onSubmit={event => { event.preventDefault(); const q = text.trim(); if (q === query) setReload(n => n + 1); else onSearch(q) }}>
      <Search size={17} aria-hidden="true" />
      <input type="search" aria-label={bn ? 'মেইল খুঁজুন' : 'Search mail'} value={text} maxLength={256} placeholder={bn ? 'প্রেরক বা বিষয় খুঁজুন' : 'Search sender or subject'} onChange={e => setText(e.target.value)} />
      {(text || query) && <button type="button" className="post-icon" aria-label={bn ? 'অনুসন্ধান মুছুন' : 'Clear search'} onClick={() => { setText(''); onSearch('') }}><X size={16} aria-hidden="true" /></button>}
      <button type="submit" className="post-search-go" aria-label={bn ? 'অনুসন্ধান চালান' : 'Run search'}><ArrowRight size={17} aria-hidden="true" /></button>
    </form>
    <div className={`post-list-tools${selecting ? ' is-selecting' : ''}`}>
      <label className="post-check post-page-select">
        <input type="checkbox" disabled={!pickable.length} checked={!!pickable.length && pickedHere === pickable.length} aria-label={bn ? 'এই পৃষ্ঠার সব চিঠি বাছুন' : 'Select all on this page'}
          ref={el => { if (el) el.indeterminate = pickedHere > 0 && pickedHere < pickable.length }}
          onChange={e => { const on = e.target.checked; setPicked(prev => { const next = new Map(prev); for (const row of pickable) if (on) next.set(row.id, row); else next.delete(row.id); return next }) }} />
      </label>
      <span className="post-page-count" role="status">{selecting ? (bn ? `${count(chosen.length)}টি বাছাই` : `${count(chosen.length)} selected`)
        : data && !data.error ? messages(rows.length) : (bn ? 'মেইল তালিকা' : 'Message list')}</span>
      <div className="post-list-controls">{selecting ? <>
        {trash ? <>
          {tool(bn ? `${messages(chosen.length)} ফেরান` : `Restore ${messages(chosen.length)}`, bn ? 'ফেরান' : 'Restore', ArchiveRestore, () => void run('restore', chosen))}
          {tool(bn ? `${messages(chosen.length)} চিরতরে মুছুন` : `Delete ${messages(chosen.length)} forever`, bn ? 'মুছুন' : 'Delete', Trash2, () => purge(chosen), 'is-danger')}
        </> : <>
          {folder === 'spam' && tool(bn ? `${messages(chosen.length)} স্প্যাম নয়` : `Mark ${messages(chosen.length)} as not spam`, bn ? 'স্প্যাম নয়' : 'Not spam', Inbox, () => void run('notSpam', chosen))}
          {inInbox.length > 0 && tool(bn ? `${messages(inInbox.length)} আর্কাইভ করুন` : `Archive ${messages(inInbox.length)}`, bn ? 'আর্কাইভ' : 'Archive', Archive, () => void run('archive', inInbox))}
          {folder !== 'sent' && (anyUnread ? tool(bn ? `${messages(chosen.length)} পঠিত করুন` : `Mark ${messages(chosen.length)} as read`, bn ? 'পঠিত' : 'Read', MailOpen, () => void run('read', chosen))
            : tool(bn ? `${messages(chosen.length)} অপঠিত করুন` : `Mark ${messages(chosen.length)} as unread`, bn ? 'অপঠিত' : 'Unread', Mail, () => void run('unread', chosen)))}
          {tool(bn ? `${messages(chosen.length)} ট্র্যাশে সরান` : `Move ${messages(chosen.length)} to Trash`, bn ? 'মুছুন' : 'Delete', Trash2, () => void run('trash', chosen), 'is-danger')}
        </>}
        <button type="button" className="post-icon" aria-label={bn ? 'বাছাই বাতিল করুন' : 'Clear selection'} onClick={() => setPicked(new Map())}><X size={18} aria-hidden="true" /></button>
      </> : <>
        {trash && rows.length > 0 && <button type="button" className="post-text-btn post-text-danger" onClick={() => onPurge({ ids: 'all' })}><Trash2 size={15} aria-hidden="true" />{bn ? 'ট্র্যাশ খালি করুন' : 'Empty Trash'}</button>}
        {!trash && <button type="button" aria-pressed={unread} className="post-filter" onClick={onUnread}><ListFilter size={15} aria-hidden="true" />{bn ? 'শুধু অপঠিত' : 'Unread only'}</button>}
        <button type="button" className={`post-icon${refreshing ? ' is-refreshing' : ''}`} aria-label={bn ? 'তালিকা রিফ্রেশ করুন' : 'Refresh mailbox'} disabled={!data || refreshing} onClick={() => setReload(n => n + 1)}><RefreshCw size={16} aria-hidden="true" /></button>
      </>}</div>
    </div>
    {feedback && <p role="status" className="post-notice">{feedback}</p>}
    {!data ? <div className="post-list-wait" role="status"><span className="sr-only">{bn ? 'Gmail থেকে মেইল আসছে…' : 'Fetching mail from Gmail…'}</span>{[0, 1, 2, 3, 4].map(i => <div key={i} aria-hidden="true"><i /><span><i /><i /></span></div>)}</div>
      : data.error ? <div className="post-empty" role="alert"><p>{data.error}</p><button type="button" className="post-btn" onClick={() => setReload(n => n + 1)}>{bn ? 'আবার চেষ্টা করুন' : 'Try again'}</button></div>
      : !rows.length ? <div className="post-empty"><span className="post-empty-mark">{trash ? <Trash2 size={26} strokeWidth={1.4} aria-hidden="true" /> : <Inbox size={26} strokeWidth={1.4} aria-hidden="true" />}</span>
          <h3>{query || unread ? (bn ? 'কোনো মিল পাওয়া যায়নি' : 'No matching messages') : trash ? (bn ? 'ট্র্যাশ খালি' : 'Trash is empty') : (bn ? 'এখানে কোনো মেইল নেই' : 'No messages here')}</h3>
          {(query || unread) && <p>{bn ? 'অন্য শব্দ ব্যবহার করুন অথবা ফিল্টার সরান।' : 'Try a different search or remove the filter.'}</p>}</div>
      : <ul ref={list} tabIndex={-1} className={`post-rows${selecting ? ' is-selecting' : ''}`} aria-label={bn ? 'মেইল' : 'Messages'} aria-busy={refreshing}>{rows.map(row => {
        const title = subjectLine(row.subject, bn), isUnread = row.labelIds.includes('UNREAD'), starred = row.labelIds.includes('STARRED'), on = picked.has(row.id)
        const person = correspondent(folder === 'sent' ? row.to : row.from, bn), heading = mailDay(row.date, bn), showDay = heading !== day
        day = heading
        return <li key={row.id}>
          {showDay && <p className="post-day">{heading}</p>}
          <div className={`post-row${isUnread ? ' is-unread' : ''}${on ? ' is-picked' : ''}`}>
            <label className="post-pick"><input type="checkbox" aria-label={`${bn ? 'বাছুন:' : 'Select'} ${title}`} disabled={!selectable(row)} checked={on} onChange={e => pick(row, e.target.checked)} />
              <span className={`post-face tint-${senderTint(person)}`} aria-hidden="true">{on ? <Check size={18} strokeWidth={2.6} /> : person.replace(/^[^\p{L}\p{N}]+/u, '').slice(0, 1).toLocaleUpperCase() || '?'}</span></label>
            <button type="button" className="post-row-open" aria-label={`${bn ? 'পড়ুন:' : 'Read'} ${title}`} onClick={e => tap(e, row)}
              onPointerDown={e => press(e, row)} onPointerUp={release} onPointerCancel={release} onPointerLeave={release} onContextMenu={e => { if (hold.current.fired) e.preventDefault() }}>
              <span className="post-row-top"><span className="post-row-sender" dir="auto">{isUnread && <span className="sr-only">{bn ? 'অপঠিত: ' : 'Unread: '}</span>}{folder === 'sent' && (bn ? 'প্রাপক: ' : 'To: ')}{person}</span>
                <span className="post-row-date">{isUnread && <i className="post-unread-dot" aria-hidden="true" />}{mailDate(row.date, bn)}</span></span>
              <span className="post-row-subject" dir="auto">{title}</span>
              {row.snippet && <span className="post-row-snippet" dir="auto">{row.snippet}</span>}
            </button>
            <div className="post-row-actions">{trash
              ? <button type="button" className="post-icon" aria-label={`${bn ? 'ফেরান:' : 'Restore'} ${title}`} title={bn ? 'ফেরান' : 'Restore'} onClick={() => void run('restore', [row])}><ArchiveRestore size={17} aria-hidden="true" /></button>
              : <button type="button" className="post-icon post-star" aria-pressed={starred} aria-label={`${starred ? (bn ? 'তারা সরান:' : 'Unstar') : (bn ? 'তারা দিন:' : 'Star')} ${title}`} disabled={starring !== null} onClick={() => void star(row)}><Star size={17} fill={starred ? 'currentColor' : 'none'} aria-hidden="true" /></button>}
              {selectable(row) && <button type="button" className="post-icon post-row-delete" aria-label={`${trash ? (bn ? 'চিরতরে মুছুন:' : 'Delete forever:') : (bn ? 'ট্র্যাশে সরান:' : 'Move to Trash:')} ${title}`} title={trash ? (bn ? 'চিরতরে মুছুন' : 'Delete forever') : (bn ? 'ট্র্যাশে সরান' : 'Move to Trash')}
                onClick={() => trash ? purge([row]) : void run('trash', [row])}><Trash2 size={17} aria-hidden="true" /></button>}</div>
          </div>
        </li>
      })}</ul>}
    {(cursors.length > 1 || data?.next) && <div className="post-pagination">
      <button type="button" className="post-btn" disabled={cursors.length === 1} onClick={() => setCursors(p => p.slice(0, -1))}><ArrowLeft size={15} aria-hidden="true" />{bn ? 'পূর্ববর্তী' : 'Previous'}</button>
      <span>{bn ? 'পৃষ্ঠা' : 'Page'} {count(cursors.length)}</span>
      <button type="button" className="post-btn" disabled={!data?.next || refreshing} onClick={() => { if (data?.next) setCursors(p => [...p, data.next!]) }}>{bn ? 'পরবর্তী' : 'Next'}<ArrowRight size={15} aria-hidden="true" /></button>
    </div>}
  </div>
}
