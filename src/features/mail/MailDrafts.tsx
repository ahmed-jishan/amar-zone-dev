'use client'

import { useEffect, useId, useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, FilePenLine, RefreshCw } from 'lucide-react'
import { gmailAuth, type MailAccount } from '@/lib/mail/gmailAuth'
import { composeNotice, draftPageSize, listDrafts } from '@/lib/mail/gmailCompose'
import './composer.css'

type Props = { account: MailAccount; bn: boolean; onOpen: (id: string) => void; revision: number }
export default function MailDrafts(props: Props) {
  return <DraftLedger key={JSON.stringify([props.account.id, props.account.email, props.revision])} {...props} />
}

function DraftLedger({ account, bn, onOpen }: Props) {
  const [lease] = useState(() => { try { return gmailAuth.signalFor(account) } catch { return null } })
  const [pages, setPages] = useState<(string | undefined)[]>([undefined])
  const [page, setPage] = useState<Awaited<ReturnType<typeof listDrafts>> | null>(null), [error, setError] = useState<unknown>(null)
  const [ended, setEnded] = useState(false), heading = useId()
  const t = (en: string, bangla: string) => bn ? bangla : en
  const fmt = (n: number) => n.toLocaleString(bn ? 'bn-BD' : 'en')

  useEffect(() => {
    const job = new AbortController()
    const retire = () => { job.abort(); setPage(null); setError(null); setEnded(true) }
    if (!lease || lease.aborted) { retire(); return }
    const valid = () => !job.signal.aborted && !lease.aborted
    lease.addEventListener('abort', retire, { once: true })
    void listDrafts(account, pages[pages.length - 1], job.signal).then(result => {
      if (!valid()) return
      if (result.next && pages.includes(result.next)) throw new Error('Pagination changed')
      setPage(result)
    }).catch(err => { if (valid()) setError(err) })
    return () => { job.abort(); lease.removeEventListener('abort', retire) }
  }, [account, lease, pages])

  function show(next: (string | undefined)[]) { setPage(null); setError(null); setPages(next) }
  function open(id: string) {
    try { if (lease && !lease.aborted && gmailAuth.signalFor(account) === lease) onOpen(id) }
    catch { setPage(null); setEnded(true) }
  }
  const active = lease && !lease.aborted && !ended
  return <section className="post-drafts" aria-labelledby={heading} lang={bn ? 'bn' : 'en'}>
    <header className="drafts-heading"><div><p className="letter-kicker">{t('Correspondence file', 'চিঠির খাতা')}</p>
      <h2 id={heading}>{t('Gmail drafts', 'Gmail-এর খসড়া')}</h2></div>
      <button type="button" className="letter-close" aria-label={t('Refresh drafts', 'খসড়ার তালিকা আবার দেখুন')} disabled={!active || (!page && !error)}
        onClick={() => show([undefined])}><RefreshCw size={17} aria-hidden="true" /></button></header>
    <p className="drafts-caption">{t('Saved in Gmail', 'Gmail-এ সংরক্ষিত')}{active && <> <span aria-hidden="true">/</span> <bdi>{account.email}</bdi></>}</p>
    {!active ? <p className="drafts-empty" role="status">{t('This mailbox is no longer active.', 'এই ডাকবাক্সটি আর সক্রিয় নেই।')}</p>
      : error ? <p className="letter-error" role="alert">{composeNotice(error, bn)}</p>
      : !page ? <p className="drafts-empty" role="status">{t('Reading Gmail drafts…', 'Gmail থেকে খসড়া আনা হচ্ছে…')}</p>
      : !page.items.length ? <div className="drafts-empty" role="status"><FilePenLine size={23} aria-hidden="true" /><p>
        {pages.length === 1 && !page.next ? t('No drafts in this mailbox.', 'এই ডাকবাক্সে কোনো খসড়া নেই।') : t('No drafts remain on this page.', 'এই পাতায় আর কোনো খসড়া নেই।')}</p></div>
      : <ol className="drafts-list">{page.items.map((row, i) => <li key={row.id}><button type="button" onClick={() => open(row.id)}
        aria-label={`${t('Open draft', 'খসড়াটি খুলুন')}: ${row.subject || t('(No subject)', '(বিষয় নেই)')}`}>
        <span aria-hidden="true" className="drafts-index">{fmt((pages.length - 1) * draftPageSize + i + 1)}</span>
        <span className="drafts-entry"><strong dir="auto">{row.subject || t('(No subject)', '(বিষয় নেই)')}</strong>
          <small>{row.to ? <>{t('To', 'প্রাপক')}: <bdi>{row.to}</bdi></> : t('No To address', 'প্রাপকের ঘরে ঠিকানা নেই')}</small></span>
        {row.date !== null && <time dateTime={new Date(row.date).toISOString()}>{new Intl.DateTimeFormat(bn ? 'bn-BD' : 'en', { month: 'short', day: 'numeric' }).format(row.date)}</time>}
        <ArrowRight size={15} aria-hidden="true" /></button></li>)}</ol>}
    {active && (pages.length > 1 || page?.next) && <nav className="drafts-pager" aria-label={t('Draft pages', 'খসড়ার পাতা')}>
      <button type="button" className="letter-btn" disabled={pages.length === 1} onClick={() => show(pages.slice(0, -1))}><ChevronLeft size={16} aria-hidden="true" />{t('Previous', 'আগের পাতা')}</button>
      <span aria-live="polite">{t('Page', 'পাতা')} {fmt(pages.length)}</span><button type="button" className="letter-btn" disabled={!page?.next}
        onClick={() => { if (page?.next) show([...pages, page.next]) }}>{t('Next', 'পরের পাতা')}<ChevronRight size={16} aria-hidden="true" /></button>
    </nav>}
  </section>
}
