'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { Archive, ArchiveRestore, Bell, BriefcaseBusiness, CheckSquare, Clock, ExternalLink, Forward, Inbox, Mail, MailOpen, Paperclip, ReceiptText, Reply, Star, Trash2 } from 'lucide-react'
import type { MailSource } from '@/app/(tabs)/tasks/types'
import type { MailAccount } from '@/lib/mail/gmailAuth'
import { GmailRequestError } from '@/lib/mail/gmailRequest'
import { changeMail, openLinkedMail, openMail, originalMailUrl, type MailDetail } from '@/lib/mail/mailbox'
import { useTaskStore } from '@/lib/store/taskStore'
import { correspondent, mailDate, problem, subjectLine } from './mailFormat'
import PostDialog from './PostDialog'
import MailFollowUpForm from './MailFollowUpForm'
import { linkedFollowUp, type FollowUpDraft } from './followUp'
import type { JobCard, JobStage } from './jobs/types'

const MailReceipt = dynamic(() => import('./MailReceipt'), { ssr: false })
const ManualJobForm = dynamic(() => import('./jobs/ManualJobForm'), { ssr: false })

export default function MailReader({ account, id, source, expectedThread, bn, onClose, onChange, onCompose, onAct, onPurge, onMoved, onLinkedOpen, jobCards, onJobs, onTrackJob }: {
  account: MailAccount; id: string; source?: MailSource; expectedThread?: string; bn: boolean; onClose: () => void; onChange: () => void; onLinkedOpen: () => void
  onCompose: (kind: 'reply' | 'forward', message: MailDetail) => void; onAct: (action: 'trash' | 'restore', mail: MailDetail) => void; onPurge: (mail: MailDetail) => void; onMoved: (notice: string) => void
  jobCards:JobCard[]; onJobs:()=>void; onTrackJob:(mail:MailDetail,input:{company:string;role:string;stage:JobStage})=>void
}) {
  const [mail, setMail] = useState<MailDetail | null>(null), [labels, setLabels] = useState<readonly string[]>([])
  const [loadError, setLoadError] = useState<'missing' | 'offline' | 'failed' | null>(null), [markReadFailed, setMarkReadFailed] = useState(false)
  const [error, setError] = useState(''), [attempt, setAttempt] = useState(0), [working, setWorking] = useState(false)
  const [panel, setPanel] = useState<FollowUpDraft['kind'] | 'receipt' | 'job' | null>(null), [savedId, setSavedId] = useState(''), [jobSaved,setJobSaved] = useState(false)
  const actionMenu = useRef<HTMLDetailsElement>(null)
  const task = useTaskStore(s => mail ? linkedFollowUp(s.tasks, account.id, mail) ?? s.tasks.find(t => t.id === savedId && t.status !== 'archived') : undefined)
  const live = useRef<AbortController | null>(null), writing = useRef(false)

  useEffect(() => {
    const c = new AbortController(); live.current = c
    setMail(null); setLoadError(null); setMarkReadFailed(false); setError(''); setWorking(false)
    void (async () => {
      let detail: MailDetail
      try { detail = source ? await openLinkedMail(account, source, { signal: c.signal }) : await openMail(account, id, { signal: c.signal, expectedThread }) }
      catch (err) {
        if (!c.signal.aborted) setLoadError(err instanceof GmailRequestError && err.status === 404 ? 'missing' : navigator.onLine === false ? 'offline' : 'failed')
        return
      }
      if (c.signal.aborted) return
      setMail(detail); setLabels(detail.labelIds)
      if (source) onLinkedOpen()
      if (!detail.labelIds.includes('UNREAD') || (detail.truncated && !detail.body.trim())) return
      writing.current = true; setWorking(true)
      try {
        const next = await changeMail(account, detail.id, 'read', { signal: c.signal })
        if (!c.signal.aborted) { setLabels(next); onChange() }
      } catch { if (!c.signal.aborted) setMarkReadFailed(true) }
      finally { if (!c.signal.aborted) { writing.current = false; setWorking(false) } }
    })()
    return () => { c.abort(); live.current = null; writing.current = false }
  }, [account, id, source, expectedThread, attempt, onChange, onLinkedOpen])

  async function label(action: Parameters<typeof changeMail>[2], moved?: string) {
    const c = live.current
    if (!c || writing.current || !mail) return
    writing.current = true; setWorking(true); setError('')
    try {
      const next = await changeMail(account, mail.id, action, { signal: c.signal })
      if (c.signal.aborted) return
      setLabels(next); setMarkReadFailed(false)
      if (moved) onMoved(moved); else onChange()
    } catch (err) { if (!c.signal.aborted) { if (action === 'read') setMarkReadFailed(true); else setError(problem(err, bn)) } }
    finally { writing.current = false; if (!c.signal.aborted) setWorking(false) }
  }

  function show(next: NonNullable<typeof panel>) {
    if (actionMenu.current) actionMenu.current.open = false
    setPanel(panel === next ? null : next)
  }

  const unread = labels.includes('UNREAD'), starred = labels.includes('STARRED'), spam = labels.includes('SPAM'), trash = labels.includes('TRASH')
  const tracked = mail && jobCards.some(c => c.threadKeys.includes(mail.threadId || mail.id))
  const originalId = mail ?? (source?.threadId || expectedThread || id)
  const original = source || expectedThread || mail?.truncated || (loadError && loadError !== 'missing') ? originalMailUrl(account, originalId) : null
  const originalLink = original && <a className="post-btn" href={original} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
    onClick={e => { if (originalMailUrl(account, originalId) !== original) e.preventDefault() }}>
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
        <div className="post-reader-tools" role="group" aria-label={bn ? 'চিঠি পরিচালনা' : 'Message actions'}>
          {trash ? <>
            <button type="button" className="post-tool" disabled={working} onClick={() => onAct('restore', { ...mail, labelIds: labels })}><ArchiveRestore size={19} aria-hidden="true" />{bn ? 'ফেরান' : 'Restore'}</button>
            <button type="button" className="post-tool post-text-danger" disabled={working} onClick={() => onPurge(mail)}><Trash2 size={19} aria-hidden="true" />{bn ? 'চিরতরে মুছুন' : 'Delete forever'}</button>
          </> : !labels.includes('DRAFT') && <button type="button" className="post-tool post-text-danger" disabled={working} onClick={() => onAct('trash', { ...mail, labelIds: labels })}><Trash2 size={19} aria-hidden="true" />{bn ? 'মুছুন' : 'Delete'}</button>}
          {trash ? null : spam ? <button type="button" className="post-tool" disabled={working} onClick={() => void label('notSpam', bn ? 'স্প্যাম থেকে ইনবক্সে নেওয়া হয়েছে।' : 'Moved from Spam to Inbox.')}><Inbox size={19} aria-hidden="true" />{bn ? 'স্প্যাম নয়' : 'Not spam'}</button>
            : labels.includes('INBOX') ? <button type="button" className="post-tool" disabled={working} onClick={() => void label('archive', bn ? 'চিঠিটি আর্কাইভ করা হয়েছে।' : 'Message archived.')}><Archive size={19} aria-hidden="true" />{bn ? 'আর্কাইভ' : 'Archive'}</button>
            : <button type="button" className="post-tool" disabled={working} onClick={() => void label('inbox', bn ? 'ইনবক্সে নেওয়া হয়েছে।' : 'Moved to Inbox.')}><Inbox size={19} aria-hidden="true" />{bn ? 'ইনবক্সে নিন' : 'Move to Inbox'}</button>}
          <button type="button" className="post-tool" disabled={working} onClick={() => void label(unread ? 'read' : 'unread')}>{unread ? <MailOpen size={19} aria-hidden="true" /> : <Mail size={19} aria-hidden="true" />}{unread ? (bn ? 'পঠিত করুন' : 'Mark read') : (bn ? 'অপঠিত করুন' : 'Mark unread')}</button>
          {!trash && <button type="button" className="post-tool post-star" disabled={working} aria-pressed={starred} onClick={() => void label(starred ? 'unstar' : 'star')}><Star size={19} fill={starred ? 'currentColor' : 'none'} aria-hidden="true" />{starred ? (bn ? 'তারা সরান' : 'Unstar') : (bn ? 'তারা দিন' : 'Star')}</button>}
        </div>
        <h3 className="post-subject" dir="auto">{subjectLine(mail.subject, bn)}</h3>
        <div className="post-reader-actions">
          {!trash && <button type="button" className="post-btn post-btn--ink" onClick={() => onCompose('reply', mail)}><Reply size={17} aria-hidden="true" />{bn ? 'উত্তর দিন' : 'Reply'}</button>}
          {task ? <Link className="post-btn" href={`/tasks/?task=${encodeURIComponent(task.id)}`} prefetch={false}><CheckSquare size={16} />{bn ? 'ফলো-আপ দেখুন' : 'View follow-up'}</Link>
            : <button type="button" className="post-btn" aria-expanded={panel === 'follow'} onClick={() => show('follow')}><CheckSquare size={16} />{bn ? 'ফলো-আপ রাখুন' : 'Follow up'}</button>}
          <button type="button" className="post-btn" disabled={task?.completed} aria-expanded={panel === 'later'} onClick={() => show('later')}><Clock size={16} />{bn ? 'পরে মনে করান' : 'Remind me later'}</button>
        </div>
        <details ref={actionMenu} className="post-more"><summary>{bn ? 'আরও' : 'More actions'}</summary><div className="post-tool-row">
          <button type="button" className="post-btn" disabled={task?.completed} onClick={() => show('bill')}><Bell size={16} />{bn ? 'অপরিশোধিত বিলের রিমাইন্ডার' : 'Remind me to pay a bill'}</button>
          <button type="button" className="post-btn" onClick={() => show('receipt')}><ReceiptText size={16} />{bn ? 'পরিশোধের রসিদ থেকে খরচ' : 'Record a paid receipt'}</button>
          {!spam && !trash && !labels.includes('DRAFT') && <button type="button" className="post-btn" onClick={() => tracked ? onJobs() : show('job')}><BriefcaseBusiness size={16} />{tracked ? (bn ? 'চাকরির আবেদন দেখুন' : 'View job application') : (bn ? 'চাকরির আবেদন হিসেবে রাখুন' : 'Track as job application')}</button>}
          <button type="button" className="post-btn" onClick={() => onCompose('forward', mail)}><Forward size={16} />{bn ? 'ফরওয়ার্ড' : 'Forward'}</button>
        </div></details>
        {panel === 'receipt' ? <MailReceipt account={account} mail={mail} bn={bn} onClose={() => setPanel(null)} />
          : panel === 'job' ? <ManualJobForm account={account} mail={mail} bn={bn} onClose={() => setPanel(null)} onSave={input => { onTrackJob(mail,input); setPanel(null); setJobSaved(true) }} />
          : panel && <MailFollowUpForm key={panel} account={account} mail={mail} task={task} kind={panel} bn={bn} onClose={() => setPanel(null)} onSave={taskId => { setSavedId(taskId); setPanel(null) }} />}
        {jobSaved && <p role="status" className="post-smallprint">{bn ? 'চাকরির আবেদন সংরক্ষিত।' : 'Job application saved.'}</p>}
        {savedId && !panel && <p role="status" className="post-smallprint">{bn ? 'ফলো-আপ সংরক্ষিত।' : 'Follow-up saved.'}</p>}
        {markReadFailed && <p className="post-notice post-notice--error" role="alert">{bn ? 'চিঠিটি পঠিত হিসেবে চিহ্নিত হয়েছে কি না Gmail নিশ্চিত করতে পারেনি।' : 'Gmail could not confirm that this message was marked as read.'}</p>}
        <div className="post-from"><span className="post-avatar" aria-hidden="true">{correspondent(mail.from, bn).slice(0,1).toLocaleUpperCase()}</span><div><strong dir="auto">{correspondent(mail.from, bn)}</strong><span>{mailDate(mail.date, bn, true)}</span></div></div>
        <details className="post-envelope-details"><summary>{bn ? 'প্রেরক ও প্রাপকের ঠিকানা' : 'Sender and recipients'}</summary><dl>
          <dt>{bn ? 'প্রেরক' : 'From'}</dt><dd dir="auto">{mail.from || (bn ? 'উল্লেখ নেই' : 'Not supplied')}</dd>
          <dt>{bn ? 'প্রাপক' : 'To'}</dt><dd dir="auto">{mail.to || (bn ? 'উল্লেখ নেই' : 'Not supplied')}</dd>
          {mail.replyTo && mail.replyTo !== mail.from && <><dt>Reply-To</dt><dd dir="auto">{mail.replyTo}</dd></>}
          {mail.cc && <><dt>Cc</dt><dd dir="auto">{mail.cc}</dd></>}
        </dl></details>
        {mail.truncated && <div className="post-notice"><p role="status">{bn ? 'সম্পূর্ণ চিঠিটি এখানে দেখানো যায়নি।' : 'The full message could not be displayed here.'}</p>{originalLink}</div>}
        {(source || expectedThread) && !mail.truncated && <div className="post-thread-note">{expectedThread ? (bn ? 'ফলো-আপে আসা উত্তর' : 'Reply received for this follow-up') : source?.threadId ? (bn ? 'কথোপকথনের সর্বশেষ চিঠি' : 'Latest message in the linked conversation') : (bn ? 'ফলো-আপের চিঠি' : 'Linked message')} {originalLink}</div>}
        <div className="post-letter-body" dir="auto">{mail.body || (!mail.truncated ? (bn ? 'এই চিঠিতে কোনো লেখা নেই।' : 'This message has no text.')
          : mail.snippet.trim() ? <><small className="post-eyebrow">{bn ? 'শুধু Gmail প্রিভিউ' : 'Gmail preview only'}</small>{'\n'}{mail.snippet}</>
          : (bn ? 'এখানে দেখানোর মতো লেখা পাওয়া যায়নি।' : 'No readable text is available here.'))}</div>
        {mail.attachments.length > 0 && <section className="post-enclosures"><h4><Paperclip size={15} aria-hidden="true" />{bn ? 'সংযুক্ত ফাইল' : 'Enclosures'}</h4>
          <ul>{mail.attachments.map((file,i) => <li key={i}><span dir="auto">{file.name || (bn ? 'নামহীন ফাইল' : 'Unnamed file')}</span><small>{Number.isFinite(file.size) ? `${(file.size / 1024).toLocaleString(bn ? 'bn-BD' : 'en-GB', {maximumFractionDigits:1})} KB` : ''}</small></li>)}</ul>
          <p className="post-smallprint">{bn ? 'ফাইল ও বাইরের ছবি নিজে থেকে ডাউনলোড হয় না।' : 'Files and remote images are not downloaded automatically.'}</p></section>}
      </>}
    </div>
  </PostDialog>
}
