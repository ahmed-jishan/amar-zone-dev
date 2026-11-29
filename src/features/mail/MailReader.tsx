'use client'

import { useEffect, useRef, useState } from 'react'
import { Archive, CheckSquare, ExternalLink, Forward, Inbox, Mail, MailOpen, Paperclip, Reply, Star, Trash2 } from 'lucide-react'
import type { MailAccount } from '@/lib/mail/gmailAuth'
import { GmailRequestError } from '@/lib/mail/gmailRequest'
import { changeMail, openMail, originalMailUrl, type MailDetail } from '@/lib/mail/mailbox'
import { toLocalDateISO } from '@/lib/utils/helpers'
import { cleanable, correspondent, mailDate, problem, subjectLine } from './mailFormat'
import PostDialog from './PostDialog'
import { saveMailFollowUp } from './followUp'

export default function MailReader({ account, id, bn, onClose, onChange, onCompose, onTrash, onMoved }: {
  account: MailAccount; id: string; bn: boolean; onClose: () => void; onChange: () => void
  onCompose: (kind: 'reply' | 'forward', message: MailDetail) => void; onTrash: (id: string) => void; onMoved: (notice: string) => void
}) {
  const [mail, setMail] = useState<MailDetail | null>(null), [labels, setLabels] = useState<readonly string[]>([])
  const [loadError, setLoadError] = useState<'missing' | 'offline' | 'failed' | null>(null), [markReadFailed, setMarkReadFailed] = useState(false)
  const [error, setError] = useState(''), [attempt, setAttempt] = useState(0), [working, setWorking] = useState(false)
  const [follow, setFollow] = useState(false), [taskTitle, setTaskTitle] = useState(''), [due, setDue] = useState(''), [taskSaved, setTaskSaved] = useState(false)
  const live = useRef<AbortController | null>(null), writing = useRef(false)

  useEffect(() => {
    const c = new AbortController(); live.current = c
    setMail(null); setLoadError(null); setMarkReadFailed(false); setError(''); setWorking(false)
    void (async () => {
      let detail: MailDetail
      try { detail = await openMail(account, id, { signal: c.signal }) }
      catch (err) {
        if (!c.signal.aborted) setLoadError(err instanceof GmailRequestError && err.status === 404 ? 'missing' : navigator.onLine === false ? 'offline' : 'failed')
        return
      }
      if (c.signal.aborted) return
      setMail(detail); setLabels(detail.labelIds)
      if (!detail.labelIds.includes('UNREAD') || (detail.truncated && !detail.body.trim())) return
      writing.current = true; setWorking(true)
      try {
        const next = await changeMail(account, id, 'read', { signal: c.signal })
        if (!c.signal.aborted) { setLabels(next); onChange() }
      } catch { if (!c.signal.aborted) setMarkReadFailed(true) }
      finally { if (!c.signal.aborted) { writing.current = false; setWorking(false) } }
    })()
    return () => { c.abort(); live.current = null; writing.current = false }
  }, [account, id, attempt, onChange])

  async function label(action: Parameters<typeof changeMail>[2], moved?: string) {
    const c = live.current
    if (!c || writing.current || !mail) return
    writing.current = true; setWorking(true); setError('')
    try {
      const next = await changeMail(account, id, action, { signal: c.signal })
      if (c.signal.aborted) return
      setLabels(next); setMarkReadFailed(false)
      if (moved) onMoved(moved); else onChange()
    } catch (err) { if (!c.signal.aborted) { if (action === 'read') setMarkReadFailed(true); else setError(problem(err, bn)) } }
    finally { writing.current = false; if (!c.signal.aborted) setWorking(false) }
  }

  async function addFollowUp() {
    const c = live.current, title = taskTitle.trim()
    if (!c || writing.current || taskSaved || !title || !mail) return
    writing.current = true; setWorking(true); setError('')
    try {
      await saveMailFollowUp(account, title, due, c.signal, bn)
      if (!c.signal.aborted) { setTaskSaved(true); setFollow(false) }
    } catch (err) { if (!c.signal.aborted) setError(problem(err, bn)) }
    finally { writing.current = false; if (!c.signal.aborted) setWorking(false) }
  }

  const unread = labels.includes('UNREAD'), starred = labels.includes('STARRED'), spam = labels.includes('SPAM'), trash = labels.includes('TRASH')
  const original = mail?.truncated || (loadError && loadError !== 'missing') ? originalMailUrl(account, mail ?? id) : null
  const originalLink = original && <a className="post-btn" href={original} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
    onClick={e => { if (originalMailUrl(account, mail ?? id) !== original) e.preventDefault() }}>
    {bn ? 'মূল চিঠি Gmail-এ খুলুন' : 'Open original in Gmail'}<ExternalLink size={15} aria-hidden="true" /></a>
  return <PostDialog title={bn ? 'চিঠি' : 'Message'} caption={account.email} bn={bn} reader onClose={onClose}>
    <div className="post-dialog-pad post-reader">
      {error && <p className="post-notice post-notice--error" role="alert">{error}</p>}
      {!mail ? (loadError ? <>
        <p className="post-notice post-notice--error" role="alert">{loadError === 'missing' ? (bn ? 'এই মেইলবক্সে চিঠিটি আর পাওয়া যাচ্ছে না।' : 'This message is no longer in this mailbox.')
          : loadError === 'offline' ? (bn ? 'ইন্টারনেট সংযোগ নেই। সংযোগ ফিরলে চিঠিটি আবার খুলুন।' : 'You are offline. Reconnect to open this message.')
          : (bn ? 'চিঠিটি এখানে খোলা যায়নি। আবার চেষ্টা করুন।' : 'This message could not be opened here. Try again.')}</p>
        <div className="post-tool-row"><button type="button" className="post-btn" onClick={() => setAttempt(n => n + 1)}>{bn ? 'আবার খুলুন' : 'Try again'}</button>{originalLink}</div>
      </> : <p role="status" className="post-deck">{bn ? 'চিঠি খোলা হচ্ছে…' : 'Opening message…'}</p>) : <>
        <h3 className="post-subject" dir="auto">{subjectLine(mail.subject, bn)}</h3>
        <div className="mb-3">{cleanable({ labelIds: labels }) ? <>
          <button type="button" className="post-btn post-btn--danger" disabled={working} onClick={() => onTrash(id)}><Trash2 size={16} aria-hidden="true" />{bn ? 'এই চিঠিটি Trash-এ পাঠানোর জন্য পর্যালোচনা করুন' : 'Review this message for Trash'}</button>
          <p className="post-smallprint">{bn ? 'পর্যালোচনায় সুরক্ষিত প্রেরকের চিঠি বাদ দেওয়া হয়।' : 'Messages from protected senders are excluded during review.'}</p>
        </> : <p className="post-smallprint">{trash ? (bn ? 'চিঠিটি ইতিমধ্যে Trash-এ আছে।' : 'This message is already in Trash.')
          : (bn ? 'এই চিঠিটি সুরক্ষিত। তারকা চিহ্নিত, গুরুত্বপূর্ণ, পাঠানো ও খসড়া চিঠি Trash পর্যালোচনায় আসে না।' : 'This message is protected. Starred, important, sent and draft messages are excluded from Trash review.')}</p>}</div>
        {markReadFailed && <p className="post-notice post-notice--error" role="alert">{bn ? 'চিঠিটি পঠিত হিসেবে চিহ্নিত হয়েছে কি না Gmail নিশ্চিত করতে পারেনি।' : 'Gmail could not confirm that this message was marked as read.'}</p>}
        <div className="post-from"><span className="post-avatar" aria-hidden="true">{correspondent(mail.from, bn).slice(0,1).toLocaleUpperCase()}</span><div><strong dir="auto">{correspondent(mail.from, bn)}</strong><span>{mailDate(mail.date, bn, true)}</span></div></div>
        <details className="post-envelope-details"><summary>{bn ? 'প্রেরক ও প্রাপকের ঠিকানা' : 'Sender and recipients'}</summary><dl>
          <dt>{bn ? 'প্রেরক' : 'From'}</dt><dd dir="auto">{mail.from || (bn ? 'উল্লেখ নেই' : 'Not supplied')}</dd>
          <dt>{bn ? 'প্রাপক' : 'To'}</dt><dd dir="auto">{mail.to || (bn ? 'উল্লেখ নেই' : 'Not supplied')}</dd>
          {mail.replyTo && mail.replyTo !== mail.from && <><dt>Reply-To</dt><dd dir="auto">{mail.replyTo}</dd></>}
          {mail.cc && <><dt>Cc</dt><dd dir="auto">{mail.cc}</dd></>}
        </dl></details>
        {mail.truncated && <div className="post-notice"><p role="status">{bn ? 'সম্পূর্ণ চিঠিটি এখানে দেখানো যায়নি।' : 'The full message could not be displayed here.'}</p>{originalLink}</div>}
        <div className="post-letter-body" dir="auto">{mail.body || (!mail.truncated ? (bn ? 'এই চিঠিতে কোনো লেখা নেই।' : 'This message has no text.')
          : mail.snippet.trim() ? <><small className="post-eyebrow">{bn ? 'শুধু Gmail প্রিভিউ' : 'Gmail preview only'}</small>{'\n'}{mail.snippet}</>
          : (bn ? 'এখানে দেখানোর মতো লেখা পাওয়া যায়নি।' : 'No readable text is available here.'))}</div>
        {mail.attachments.length > 0 && <section className="post-enclosures"><h4><Paperclip size={15} aria-hidden="true" />{bn ? 'সংযুক্ত ফাইল' : 'Enclosures'}</h4>
          <ul>{mail.attachments.map((file,i) => <li key={i}><span dir="auto">{file.name || (bn ? 'নামহীন ফাইল' : 'Unnamed file')}</span><small>{Number.isFinite(file.size) ? `${(file.size / 1024).toLocaleString(bn ? 'bn-BD' : 'en-GB', {maximumFractionDigits:1})} KB` : ''}</small></li>)}</ul>
          <p className="post-smallprint">{bn ? 'ফাইল ও বাইরের ছবি নিজে থেকে ডাউনলোড হয় না।' : 'Files and remote images are not downloaded automatically.'}</p></section>}
        <div className="post-reader-actions">
          {!trash && <button type="button" className="post-btn post-btn--ink" onClick={() => onCompose('reply', mail)}><Reply size={17} aria-hidden="true" />{bn ? 'উত্তর দিন' : 'Reply'}</button>}
          <button type="button" className="post-btn" onClick={() => onCompose('forward', mail)}><Forward size={16} aria-hidden="true" />{bn ? 'ফরওয়ার্ড' : 'Forward'}</button>
          <button type="button" className="post-btn" disabled={taskSaved} aria-expanded={follow} onClick={() => { if (!follow && !taskTitle) { setTaskTitle(subjectLine(mail.subject, bn).slice(0,120)); setDue(toLocalDateISO(new Date())) } setFollow(!follow) }}><CheckSquare size={16} aria-hidden="true" />{taskSaved ? (bn ? 'কাজটি সংরক্ষিত' : 'Task saved') : (bn ? 'ফলো-আপ' : 'Follow up')}</button>
        </div>
        {follow && <form className="post-follow" onSubmit={e => { e.preventDefault(); void addFollowUp() }}>
          <h4>{bn ? 'চিঠি থেকে SelfSync-এ কাজ' : 'Make a SelfSync task'}</h4>
          <label>{bn ? 'কাজের নাম' : 'Task title'}<input required maxLength={120} value={taskTitle} onChange={e => setTaskTitle(e.target.value)} /></label>
          <label>{bn ? 'কাজের তারিখ' : 'Due date'}<input type="date" value={due} onChange={e => setDue(e.target.value)} /></label>
          <p className="post-smallprint">{bn ? 'শুধু এই নাম ও তারিখ Tasks-এ যাবে, চিঠির লেখা বা ঠিকানা নয়। কাজটি আপনার স্বাভাবিক ব্যাকআপে থাকতে পারে।' : 'Only this title and date go into Tasks, not the message or its addresses. Your normal task backups can include it.'}</p>
          <button className="post-btn post-btn--ink" type="submit" disabled={working || !taskTitle.trim()}>{bn ? 'কাজ সংরক্ষণ' : 'Save follow-up task'}</button>
        </form>}
        <div className="post-reader-tools" aria-label={bn ? 'চিঠি পরিচালনা' : 'Message actions'}>
          <button type="button" className="post-text-btn" disabled={working} onClick={() => void label(unread ? 'read' : 'unread')}>{unread ? <MailOpen size={16} /> : <Mail size={16} />}{unread ? (bn ? 'পঠিত করুন' : 'Mark read') : (bn ? 'অপঠিত করুন' : 'Mark unread')}</button>
          {!trash && <button type="button" className="post-text-btn" disabled={working} aria-pressed={starred} onClick={() => void label(starred ? 'unstar' : 'star')}><Star size={16} fill={starred ? 'currentColor':'none'} />{starred ? (bn ? 'তারা সরান' : 'Unstar') : (bn ? 'তারা দিন' : 'Star')}</button>}
          {trash ? <button type="button" className="post-text-btn" disabled={working} onClick={() => void label('untrash', bn ? 'Trash থেকে ফেরানো হয়েছে।' : 'Restored from Trash.')}><Inbox size={16} />{bn ? 'Trash থেকে ফেরান' : 'Restore from Trash'}</button>
          : spam ? <button type="button" className="post-text-btn" disabled={working} onClick={() => void label('notSpam', bn ? 'স্প্যাম থেকে ইনবক্সে নেওয়া হয়েছে।' : 'Moved from Spam to Inbox.')}><Inbox size={16} />{bn ? 'স্প্যাম নয়' : 'Not spam'}</button>
          : labels.includes('INBOX') ? <button type="button" className="post-text-btn" disabled={working} onClick={() => void label('archive', bn ? 'চিঠিটি আর্কাইভ করা হয়েছে।' : 'Message archived.')}><Archive size={16} />{bn ? 'আর্কাইভ' : 'Archive'}</button>
          : <button type="button" className="post-text-btn" disabled={working} onClick={() => void label('inbox', bn ? 'ইনবক্সে নেওয়া হয়েছে।' : 'Moved to Inbox.')}><Inbox size={16} />{bn ? 'ইনবক্সে নিন' : 'Move to Inbox'}</button>}
        </div>
      </>}
    </div>
  </PostDialog>
}
