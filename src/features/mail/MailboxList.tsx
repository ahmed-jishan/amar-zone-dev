'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Inbox, ListFilter, RefreshCw, Search, Star, Trash2, X } from 'lucide-react'
import { gmailAuth, type MailAccount } from '@/lib/mail/gmailAuth'
import { changeMail, listMailbox, type MailFolder, type MailRow } from '@/lib/mail/mailbox'
import { cleanable, correspondent, mailDate, problem, subjectLine } from './mailFormat'

type Page = { key: string; rows: readonly MailRow[]; next: string | null; error: string }
export type MailHeading = Pick<MailRow, 'id' | 'from' | 'subject'>
export type MailSelection = { ids: readonly string[]; single?: MailHeading }

const headingOf = ({ id, from, subject }: MailRow): MailHeading => ({ id, from, subject })

export default function MailboxList({ account, bn, folder, query, unread, revision, onSearch, onUnread, onOpen, onReview }: {
  account: MailAccount; bn: boolean; folder: MailFolder; query: string; unread: boolean; revision: number
  onSearch: (query: string) => void; onUnread: () => void; onOpen: (message: MailHeading) => void; onReview: (selection: MailSelection) => void
}) {
  const [text, setText] = useState(query), [cursors, setCursors] = useState<(string | undefined)[]>([undefined])
  const [page, setPage] = useState<Page | null>(null), [reload, setReload] = useState(0)
  const [selected, setSelected] = useState<Set<string>>(() => new Set()), [feedback, setFeedback] = useState('')
  const [starring, setStarring] = useState<string | null>(null)
  const writing = useRef(false), alive = useRef(false)
  const cursor = cursors[cursors.length - 1]
  const key = JSON.stringify([folder, query, unread, cursor, revision, reload])
  const data = page?.key === key ? page : null
  const pickable = (data?.rows || []).filter(cleanable).map(row => row.id)
  const targets = pickable.filter(id => selected.has(id))
  const canSelect = folder !== 'trash' && folder !== 'sent' && folder !== 'starred'
  const count = (n: number) => n.toLocaleString(bn ? 'bn-BD' : 'en-GB')
  const selectPage = bn ? 'এই পৃষ্ঠার বাছাইযোগ্য চিঠিগুলো বাছুন' : 'Select eligible messages on this page'
  const reviewLabel = bn ? `${count(targets.length)}টি চিঠি ট্র্যাশে সরানোর আগে যাচাই করুন`
    : `Review ${count(targets.length)} ${targets.length === 1 ? 'message' : 'messages'} for Trash`

  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => {
    const controller = new AbortController()
    setSelected(new Set()); setFeedback('')
    void listMailbox(account, { folder, query, unreadOnly: unread, pageToken: cursor, signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return
      const repeated = !!result.nextPageToken && cursors.includes(result.nextPageToken)
      setPage({ key, rows: result.rows, next: repeated ? null : result.nextPageToken, error: '' })
      if (repeated) setFeedback(bn ? 'Gmail একই পৃষ্ঠা ফেরত দিয়েছে। পরের পৃষ্ঠায় যাওয়ার আগে রিফ্রেশ করুন।' : 'Gmail repeated a page token. Refresh before paging further.')
    }).catch(err => {
      if (!controller.signal.aborted) setPage({ key, rows: [], next: null, error: problem(err, bn) })
    })
    return () => controller.abort()
  }, [account, bn, cursor, cursors, folder, key, query, unread])

  function review(ids: readonly string[]) {
    const single = ids.length === 1 ? data?.rows.find(row => row.id === ids[0]) : undefined
    onReview({ ids: Object.freeze([...ids]), single: single && headingOf(single) })
  }

  async function star(row: MailRow) {
    if (writing.current) return
    writing.current = true; setStarring(row.id); setFeedback('')
    try {
      const lease = gmailAuth.signalFor(account)
      const labels = await changeMail(account, row.id, row.labelIds.includes('STARRED') ? 'unstar' : 'star', { signal: lease })
      if (!alive.current || lease.aborted) return
      setPage(prev => prev?.key === key ? { ...prev, rows: prev.rows.flatMap(item => item.id !== row.id ? [item]
        : folder === 'starred' && !labels.includes('STARRED') ? [] : [{ ...item, labelIds: labels }]) } : prev)
      setSelected(prev => { const next = new Set(prev); next.delete(row.id); return next })
    } catch (err) { if (alive.current) setFeedback(problem(err, bn)) }
    finally { writing.current = false; if (alive.current) setStarring(null) }
  }

  return <div className="post-list-area">
    <form className="post-search" role="search" onSubmit={event => { event.preventDefault(); const q = text.trim(); if (q === query) setReload(n => n + 1); else onSearch(q) }}>
      <Search size={17} aria-hidden="true" />
      <input type="search" aria-label={bn ? 'মেইল খুঁজুন' : 'Search mail'} value={text} maxLength={256} placeholder={bn ? 'প্রেরক, বিষয় বা Gmail ফিল্টার দিয়ে খুঁজুন' : 'Find a sender, subject or Gmail query'} onChange={e => setText(e.target.value)} />
      {(text || query) && <button type="button" className="post-icon" aria-label={bn ? 'অনুসন্ধান মুছুন' : 'Clear search'} onClick={() => { setText(''); onSearch('') }}><X size={16} aria-hidden="true" /></button>}
      <button type="submit" className="post-search-go" aria-label={bn ? 'অনুসন্ধান চালান' : 'Run search'}><ArrowRight size={17} aria-hidden="true" /></button>
    </form>
    {!!data?.rows.length && <p className="post-list-hint">{canSelect && pickable.length
      ? (bn ? 'বিষয়ে চাপলে চিঠি খুলবে। চেকবক্স শুধু বাছাই করে। ট্র্যাশ বোতামে চাপলে আগে যাচাইয়ের সুযোগ পাবেন।' : 'Tap a subject to read. Checkboxes only select. The Trash button opens a review.')
      : (bn ? 'চিঠি পড়তে বিষয়টি চাপুন। এই পৃষ্ঠার চিঠি ট্র্যাশে সরানোর জন্য বাছাই করা যায় না।' : 'Tap a subject to read. Messages on this page cannot be selected for Trash.')}</p>}
    <div className="post-list-tools">
      {canSelect && <label className="post-check post-page-select">
        <input type="checkbox" disabled={!pickable.length} checked={!!pickable.length && targets.length === pickable.length}
          ref={el => { if (el) el.indeterminate = targets.length > 0 && targets.length < pickable.length }} onChange={e => setSelected(new Set(e.target.checked ? pickable : []))} />
        <span>{selectPage}</span>
      </label>}
      <span className="post-page-count" role="status">{targets.length ? (bn ? `${count(targets.length)}টি বাছাই` : `${count(targets.length)} selected`)
        : data && !data.error ? (bn ? `এই পৃষ্ঠায় ${count(data.rows.length)}টি` : `${count(data.rows.length)} on this page`) : (bn ? 'মেইল তালিকা' : 'Message list')}</span>
      <div className="post-list-controls">{targets.length > 0 ? <button type="button" className="post-btn post-btn--danger" disabled={starring !== null} onClick={() => review(targets)}><Trash2 size={15} aria-hidden="true" />{reviewLabel}</button>
        : <button type="button" aria-pressed={unread} className="post-filter" onClick={onUnread}><ListFilter size={15} aria-hidden="true" />{bn ? 'শুধু অপঠিত' : 'Unread only'}</button>}
        <button type="button" className="post-icon" aria-label={bn ? 'তালিকা রিফ্রেশ করুন' : 'Refresh mailbox'} disabled={!data} onClick={() => setReload(n => n + 1)}><RefreshCw size={16} aria-hidden="true" /></button></div>
    </div>
    {feedback && <p role="status" className="post-notice">{feedback}</p>}
    {!data ? <div className="post-list-wait" role="status"><span className="post-eyebrow">{bn ? 'Gmail থেকে মেইল আসছে…' : 'Fetching mail from Gmail…'}</span><i /><i /><i /></div>
      : data.error ? <div className="post-empty" role="alert"><p>{data.error}</p><button type="button" className="post-btn" onClick={() => setReload(n => n + 1)}>{bn ? 'আবার চেষ্টা করুন' : 'Try again'}</button></div>
      : !data.rows.length ? <div className="post-empty"><Inbox size={30} strokeWidth={1.25} aria-hidden="true" /><h3>{query || unread ? (bn ? 'কোনো মিল পাওয়া যায়নি' : 'No matching messages') : (bn ? 'এখানে কোনো মেইল নেই' : 'No messages here')}</h3><p>{query || unread ? (bn ? 'অন্য শব্দ ব্যবহার করুন অথবা ফিল্টার সরান।' : 'Try a different search or remove the filter.') : (bn ? 'Gmail এই পৃষ্ঠায় কোনো মেইল ফেরত দেয়নি।' : 'Gmail returned no messages for this page.')}</p></div>
      : <ul className="post-rows" aria-label={bn ? 'মেইল' : 'Messages'}>{data.rows.map(row => {
        const title = subjectLine(row.subject, bn), isUnread = row.labelIds.includes('UNREAD'), starred = row.labelIds.includes('STARRED'), eligible = cleanable(row)
        const rowReview = `${bn ? 'ট্র্যাশে সরানোর আগে যাচাই করুন:' : 'Review for Trash:'} ${title}`
        return <li key={row.id} className={`post-row${isUnread ? ' is-unread' : ''}${selected.has(row.id) ? ' is-picked' : ''}`}>
          {canSelect && <label className="post-check"><input type="checkbox" aria-label={`${bn ? 'বাছুন:' : 'Select'} ${title}`} disabled={!eligible} checked={selected.has(row.id) && eligible} onChange={e => {
            const checked = e.target.checked; setSelected(prev => { const next = new Set(prev); if (checked) next.add(row.id); else next.delete(row.id); return next })
          }} /></label>}
          <button type="button" className="post-row-open" aria-label={`${bn ? 'পড়ুন:' : 'Read'} ${title}`} onClick={() => onOpen(headingOf(row))}>
            <span className="post-row-top"><span className="post-row-sender" dir="auto">{isUnread && <><i className="post-unread-dot" aria-hidden="true" /><span className="sr-only">{bn ? 'অপঠিত: ' : 'Unread: '}</span></>}{folder === 'sent' && (bn ? 'প্রাপক: ' : 'To: ')}{correspondent(folder === 'sent' ? row.to : row.from, bn)}</span>
              <span className="post-row-date">{mailDate(row.date, bn)}</span></span>
            <span className="post-row-subject" dir="auto">{title}</span>
            {row.snippet && <span className="post-row-snippet" dir="auto">{row.snippet}</span>}
          </button>
          <div className="post-row-actions"><button type="button" className="post-icon post-star" aria-pressed={starred} aria-label={`${starred ? (bn ? 'তারা সরান:' : 'Unstar') : (bn ? 'তারা দিন:' : 'Star')} ${title}`} disabled={starring !== null} onClick={() => void star(row)}><Star size={17} fill={starred ? 'currentColor' : 'none'} aria-hidden="true" /></button>
            {canSelect && eligible && !targets.length && <button type="button" className="post-icon post-text-danger" aria-label={rowReview} title={rowReview} disabled={starring !== null} onClick={() => review([row.id])}><Trash2 size={16} aria-hidden="true" /></button>}</div>
        </li>
      })}</ul>}
    {(cursors.length > 1 || data?.next) && <div className="post-pagination">
      <button type="button" className="post-btn" disabled={cursors.length === 1} onClick={() => setCursors(p => p.slice(0, -1))}><ArrowLeft size={15} aria-hidden="true" />{bn ? 'পূর্ববর্তী' : 'Previous'}</button>
      <span>{bn ? 'পৃষ্ঠা' : 'Page'} {count(cursors.length)}</span>
      <button type="button" className="post-btn" disabled={!data?.next} onClick={() => { if (data?.next) setCursors(p => [...p, data.next!]) }}>{bn ? 'পরবর্তী' : 'Next'}<ArrowRight size={15} aria-hidden="true" /></button>
    </div>}
  </div>
}
