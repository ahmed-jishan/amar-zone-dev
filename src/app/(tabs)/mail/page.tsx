'use client'

import { Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import dynamic from 'next/dynamic'
import { useRouter, useSearchParams } from 'next/navigation'
import { Archive, ArrowUpRight, BriefcaseBusiness, Check, ChevronDown, FilePenLine, Inbox, Mail, MailCheck, MailPlus, PenLine, Send, ShieldAlert, SlidersHorizontal, Star, Trash2, UsersRound, X } from 'lucide-react'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { spamReviewPending, takeSpamReview } from '@/features/commands/spamReviewRequest'
import { gmailAuth, gmailUnavailable, type MailAccount } from '@/lib/mail/gmailAuth'
import type { MailFolder } from '@/lib/mail/mailbox'
import type { MailSource } from '@/app/(tabs)/tasks/types'
import { useTaskStore } from '@/lib/store/taskStore'
import type { LetterFields } from '@/lib/mail/gmailCompose'
import type { ComposeSeed } from '@/features/mail/MailComposer'
import MailAccounts from '@/features/mail/MailAccounts'
import MailboxList from '@/features/mail/MailboxList'
import { MailToast, TrashGuard } from '@/features/mail/MailActionLayer'
import type { PurgeRequest } from '@/features/mail/PurgeDialog'
import useMailActions from '@/features/mail/useMailActions'
import { problem } from '@/features/mail/mailFormat'
import useJobTracker from '@/features/mail/jobs/useJobTracker'
import { currentJob, editJob, eraseJobs, readJobs, remindJob, trackJobMail } from '@/features/mail/jobs/jobStore'
import useReplyTracker from '@/features/mail/replies/useReplyTracker'
import { forgetReplyChecks } from '@/features/mail/replies/replyTracker'
import '@/features/mail/postroom.css'

const MailReader = dynamic(() => import('@/features/mail/MailReader'), { ssr: false })
const MailComposer = dynamic(() => import('@/features/mail/MailComposer'), { ssr: false })
const MailDrafts = dynamic(() => import('@/features/mail/MailDrafts'), { ssr: false })
const PurgeDialog = dynamic(() => import('@/features/mail/PurgeDialog'), { ssr: false })
const TriagePanel = dynamic(() => import('@/features/mail/TriagePanel'), { ssr: false })
const JobsPanel = dynamic(() => import('@/features/mail/jobs/JobsPanel'), { ssr: false })
const ReplyPanel = dynamic(() => import('@/features/mail/replies/ReplyPanel'), { ssr: false })

type Folder = MailFolder | 'drafts'
type View = { folder: Folder; query: string; unread: boolean }
type PurgeAccess = { resume: PurgeRequest | null; connecting: boolean; error: string; allow: (request: PurgeRequest) => void; cancel: () => void; resumed: () => void }
type RecoveryBook = Map<string, { email: string; fields: Readonly<LetterFields> }>
const inbox: View = { folder: 'inbox', query: '', unread: false }
const accountKey = (account: MailAccount) => JSON.stringify([account.id, account.email])
const folders = [
  { id: 'inbox', en: 'Inbox', bn: 'ইনবক্স', Icon: Inbox }, { id: 'all', en: 'All mail', bn: 'সব চিঠি', Icon: Mail }, { id: 'starred', en: 'Starred', bn: 'তারকা চিহ্নিত', Icon: Star },
  { id: 'sent', en: 'Sent', bn: 'পাঠানো', Icon: Send }, { id: 'drafts', en: 'Drafts', bn: 'ড্রাফট', Icon: FilePenLine },
  { id: 'archive', en: 'Archive', bn: 'আর্কাইভ', Icon: Archive }, { id: 'spam', en: 'Spam', bn: 'স্প্যাম', Icon: ShieldAlert },
  { id: 'trash', en: 'Trash', bn: 'ট্র্যাশ', Icon: Trash2 },
] as const
const empty = { active: null, accounts: [], epoch: 0 } as const
const snapshot = () => gmailAuth.snapshot()
const subscribe = (fn: () => void) => gmailAuth.subscribe(fn)

function Seal() {
  return <svg aria-hidden="true" className="post-seal" viewBox="0 0 93 44" fill="none"><g stroke="currentColor" strokeWidth="1.5"><circle cx="22" cy="22" r="19" /><circle cx="22" cy="22" r="15.5" strokeDasharray="2 2.8" /><path d="M12 18h20v11H12z M12 18l10 7 10-7 M41 15c10-6 14 6 25 0s15 5 24 0m-49 7c10-6 14 6 25 0s15 5 24 0m-49 7c10-6 14 6 25 0s15 5 24 0" /></g></svg>
}

function EnvelopeArt() {
  return <svg className="post-envelope-art" aria-hidden="true" viewBox="0 0 230 152" fill="none">
    <g transform="rotate(-8 116 78)"><path d="M29 31h171v101H29z" fill="var(--post-surface)" stroke="currentColor" strokeWidth="1.7" />
      <path d="M30 32l80 58a11 11 0 0 0 13 0l76-58M30 131l58-51m110 51l-55-49" stroke="currentColor" strokeWidth="1.3" />
      <path d="M35 27h160m-151-5h138" stroke="currentColor" opacity=".4" /><path d="M40 120h37m-37 5h27" stroke="currentColor" strokeWidth="1.5" /></g>
    <g transform="rotate(9 175 44)"><rect x="154" y="20" width="43" height="48" rx="1" fill="var(--post-soft)" stroke="currentColor" strokeWidth="2.3" strokeDasharray="3 2" /><path d="M159 25h33v38h-33z" stroke="currentColor" opacity=".5" /><circle cx="176" cy="41" r="9" stroke="currentColor" /><path d="M170 41l4 4 8-8m-15 19h18" stroke="currentColor" strokeWidth="2" /></g>
    <path d="M121 55c13-8 20 6 34-1s23 5 34-1m-67 9c13-8 21 6 34-1s22 5 34-1" stroke="var(--post-stamp)" strokeWidth="1.55" />
  </svg>
}

function Workspace({ account, bn, initial, remember, recovery, linked, clearRequest, showReplies, access }: { account: MailAccount; bn: boolean; initial: View; remember: (v: View) => void; recovery: RecoveryBook; linked?: MailSource; clearRequest: () => void; showReplies: boolean; access: PurgeAccess }) {
  const [view, setView] = useState(initial), [mode, setMode] = useState<'mailbox' | 'cleanup' | 'jobs' | 'replies'>(showReplies ? 'replies' : 'mailbox')
  const jobs = useJobTracker(account,bn)
  const replies = useReplyTracker(account,bn)
  const [reader, setReader] = useState<{ id: string; source?: MailSource; expectedThread?: string } | null>(null), [seed, setSeed] = useState<ComposeSeed | null>(null)
  const [initialPreset, setInitialPreset] = useState<'spam'>()
  const [commandReview, setCommandReview] = useState<'opening' | 'active' | 'expired' | 'idle'>(() => spamReviewPending() ? 'opening' : 'idle')
  const [unsent, setUnsent] = useState(() => { const copy = recovery.get(account.id); return copy?.email === account.email ? copy.fields : undefined })
  const [restoring, setRestoring] = useState(false), [discarding, setDiscarding] = useState(false)
  const [notice, setNotice] = useState(''), [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision(n => n + 1), [])
  const { act, say, toast, dismiss, guard } = useMailActions(account, bn, refresh)
  // Google consent starts a new mailbox session, so a delete that was waiting for it is reopened here to be confirmed.
  const [purge, setPurge] = useState<PurgeRequest | null>(access.resume), [purged, setPurged] = useState<ReadonlySet<string>>(() => new Set())
  const { resumed } = access
  useEffect(resumed, [resumed])
  const folder = folders.find(f => f.id === view.folder) || folders[0]
  useEffect(() => { if (linked?.accountId === account.id) setReader({ id: linked.messageId, source: linked }) }, [account.id, linked])
  useEffect(() => { if (showReplies) { setMode('replies'); setReader(null) } }, [showReplies])
  useEffect(() => {
    const request = takeSpamReview(account)
    if (request === 'open') {
      setReader(null); setInitialPreset('spam'); setMode('cleanup')
    }
    setCommandReview(previous => request === 'open' ? 'active' : request === 'expired' ? 'expired' : previous === 'opening' ? 'idle' : previous)
  }, [account])
  const foldersNav = useRef<HTMLElement>(null)
  useEffect(() => {
    const nav = foldersNav.current, chip = nav?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (nav && chip) nav.scrollLeft = chip.offsetLeft - nav.offsetLeft - (nav.clientWidth - chip.offsetWidth) / 2
  }, [mode, view.folder])
  function update(next: View) { setView(next); remember(next); setNotice('') }
  function openFolder(id: Folder) { setMode('mailbox'); setReader(null); update({ ...inbox, folder: id }) }
  function cleanup(preset?: 'spam') { setReader(null); setInitialPreset(preset); setMode('cleanup'); setNotice(''); setCommandReview('idle') }
  function openJobs() { setReader(null); setNotice(''); setMode('jobs'); if (mode !== 'jobs') void jobs.sync() }
  function openReplies() { setReader(null); setNotice(''); setMode('replies'); if (mode !== 'replies') void replies.sync() }
  function compose() { openEditor({kind:'new'}) }
  function resume() { if (unsent) { setReader(null); setRestoring(true); setSeed({kind:'new'}); setNotice('') } }
  function openEditor(next: ComposeSeed) {
    setReader(null)
    if (unsent) { setNotice(bn ? 'অন্য চিঠি লেখার আগে এই ঠিকানার অসমাপ্ত লেখাটি খুলুন বা বাদ দিন।' : 'Resume or discard this mailbox’s interrupted letter before starting another.'); return }
    setRestoring(false); setSeed(next); setNotice('')
  }
  function clearCopy() { recovery.delete(account.id); setUnsent(undefined); setDiscarding(false) }
  function interrupted(fields: Readonly<LetterFields>) {
    if (gmailAuth.snapshot().accounts.some(e => e.account.id === account.id && e.account.email === account.email)) {
      recovery.set(account.id, { email: account.email, fields: Object.freeze({ to: fields.to, cc: fields.cc, bcc: fields.bcc, subject: fields.subject, body: fields.body }) })
    }
  }
  useEffect(() => {
    if (mode === 'mailbox') return
    const back = (e: Event) => { if (document.querySelector('dialog[open]')) return; e.preventDefault(); setMode('mailbox'); refresh() }
    window.addEventListener('selfsync:back', back)
    return () => window.removeEventListener('selfsync:back', back)
  }, [mode, refresh])

  return <>
    <div className="post-workbar">
      <div className="post-mode" role="group" aria-label={bn ? 'ডাকঘরের অংশ' : 'Postroom sections'}>
        <button type="button" aria-pressed={mode === 'mailbox'} onClick={() => { setMode('mailbox') }}><Mail size={16} aria-hidden="true" />{bn ? 'মেইলবক্স' : 'Mailbox'}</button>
        <button type="button" aria-pressed={mode === 'jobs'} onClick={openJobs}><BriefcaseBusiness size={16} aria-hidden="true" />{bn ? 'চাকরির আবেদন' : 'Job applications'}</button>
        <button type="button" aria-pressed={mode === 'replies'} aria-describedby={replies.cards.length ? 'post-reply-count' : undefined} onClick={openReplies}><MailCheck size={16} aria-hidden="true" />{bn ? 'উত্তর এসেছে' : 'Replies received'}
          {!!replies.cards.length && <span className="post-mode-count" aria-hidden="true">{replies.cards.length.toLocaleString(bn ? 'bn-BD' : 'en')}</span>}</button>
        {!!replies.cards.length && <span id="post-reply-count" className="sr-only">{bn ? `${replies.cards.length.toLocaleString('bn-BD')}টি ফলো-আপ যাচাই বাকি।` : `${replies.cards.length} follow-ups to review.`}</span>}
        <button type="button" aria-pressed={mode === 'cleanup'} onClick={() => cleanup()}><SlidersHorizontal size={16} aria-hidden="true" />{bn ? 'পরিষ্কার' : 'Cleanup'}</button>
      </div>
      <button type="button" className="post-btn post-btn--ink" aria-haspopup="dialog" onClick={compose}><PenLine size={17} aria-hidden="true" />{bn ? 'চিঠি লিখুন' : 'Compose'}</button>
    </div>
    {notice && <p role="status" className="post-notice post-success"><Check size={16} aria-hidden="true" />{notice}<button type="button" className="post-icon" aria-label={bn ? 'বার্তা সরান' : 'Dismiss notice'} onClick={() => setNotice('')}><X size={15} /></button></p>}
    {unsent && !seed && <section className="post-recovery" aria-label={bn ? 'অসমাপ্ত চিঠি' : 'Interrupted letter'}>
      <strong>{bn ? 'এই ঠিকানার অসমাপ্ত লেখা আছে' : 'An unfinished letter for this address'}</strong>
      <p>{bn ? 'সেশন থামার আগের লেখা শুধু এই পর্দার মেমরিতে আছে। এটি Gmail ড্রাফট নয়। নতুন চিঠি হিসেবে খুলে প্রাপক যাচাই করুন।' : 'Your unsent text is still in this screen’s memory, not in Gmail. Reopen it as a new letter and check the recipients.'}</p>
      <div className="post-tool-row"><button type="button" className="post-btn post-btn--ink" onClick={resume}>{bn ? 'অসমাপ্ত লেখা খুলুন' : 'Resume unsent text'}</button>
        {discarding ? <><button type="button" className="post-btn post-btn--danger" onClick={clearCopy}>{bn ? 'স্থানীয় কপি বাদ দেওয়া নিশ্চিত করুন' : 'Confirm discard local copy'}</button><button type="button" className="post-btn" onClick={() => setDiscarding(false)}>{bn ? 'রাখুন' : 'Keep copy'}</button></> : <button type="button" className="post-btn" onClick={() => setDiscarding(true)}>{bn ? 'স্থানীয় কপি বাদ দিন' : 'Discard local copy'}</button>}
      </div></section>}
    {commandReview === 'expired' && <p role="status" className="post-notice">{bn ? 'Spam যাচাইয়ের অনুরোধটির মেয়াদ শেষ অথবা মেইলবক্স বদলেছে। কোনো চিঠি সরানো হয়নি।' : 'The Spam request expired or the mailbox changed. No mail was moved.'}</p>}
    {commandReview === 'opening' ? <p role="status" className="post-notice">{bn ? 'Spam যাচাইয়ের জন্য প্রস্তুত হচ্ছে…' : 'Preparing Spam review…'}</p>
      : mode === 'cleanup' ? <TriagePanel account={account} bn={bn} initialPreset={initialPreset} reviewOnEntry={initialPreset === 'spam'} fromCommand={commandReview === 'active'} onRefresh={refresh} onBack={() => { setMode('mailbox'); refresh() }} />
      : mode === 'jobs' ? <JobsPanel email={account.email} bn={bn} enabled={jobs.enabled} cards={jobs.cards} lastSync={jobs.lastSync} busy={jobs.busy} progress={jobs.progress} error={jobs.error}
          onEnable={jobs.enable} onDisable={jobs.disable} onSync={() => void jobs.sync()} onCancel={jobs.cancel}
          onOpen={(card, messageId?: string) => { try {
            const c = currentJob(readJobs(account),card)
            if (messageId !== undefined) {
              if (!c.messages.some(m => m.id === messageId)) throw new Error('This message is no longer part of the application.')
              setReader({id:messageId})
            } else setReader({id:c.messageId,source:{accountId:account.id,messageId:c.messageId,threadId:c.threadId}})
          } catch (err) { jobs.setError(problem(err,bn)) } }}
          onEdit={(card,edit) => jobs.setBook(editJob(account,card,edit))} onRemind={(card,title,link) => remindJob(account,card,title,link,bn)} />
      : mode === 'replies' ? <ReplyPanel email={account.email} bn={bn} enabled={replies.enabled} tracked={replies.tracked} cards={replies.cards} unavailable={replies.unavailable}
          checkedAt={replies.checkedAt} busy={replies.busy} error={replies.error} onEnable={replies.enable} onDisable={replies.disable} onCheck={() => void replies.sync()} onCancel={replies.cancel}
          onOpen={card => setReader(replies.open(card))} onDecision={replies.decide} />
      : <div className="post-desk">
        <nav ref={foldersNav} className="post-folders" aria-label={bn ? 'মেইল ফোল্ডার' : 'Mail folders'}><p className="post-eyebrow">{bn ? 'চিঠির খোপ' : 'Pigeonholes'}</p>
          {folders.map(({id,en,bn:label,Icon}) => <button key={id} type="button" aria-pressed={view.folder === id} onClick={() => openFolder(id)}><Icon size={17} aria-hidden="true" />{bn ? label : en}</button>)}
        </nav>
        <section className="post-shelf" aria-label={bn ? folder.bn : folder.en}>
          <header className="post-folder-head"><h2>{bn ? folder.bn : folder.en}</h2></header>
          {view.folder === 'all' && <p className="post-folder-note">{bn ? 'ইনবক্স, পাঠানো ও আর্কাইভ একসঙ্গে খুঁজুন। ড্রাফট, স্প্যাম ও ট্র্যাশ আলাদা খোপে থাকে।' : 'Search Inbox, Sent and Archive together. Drafts, Spam and Trash have separate folders.'}</p>}
          {view.folder === 'trash' && <p className="post-folder-note">{bn ? 'Gmail ৩০ দিন পর ট্র্যাশের চিঠি নিজে থেকেই মুছে দেয়।' : 'Gmail deletes messages in Trash after 30 days.'}</p>}
          {view.folder === 'spam' && <div className="post-spam-entry"><p>{bn ? 'স্প্যাম ফোল্ডার পরিষ্কারের আগে সুরক্ষিত চিঠি বাদ দিয়ে যাচাই করুন।' : 'Review the Spam folder first. Protected messages stay out of the cleanup.'}</p><button type="button" className="post-btn" onClick={() => cleanup('spam')}><ShieldAlert size={16} />{bn ? 'স্প্যাম যাচাই করুন' : 'Review Spam folder'}</button></div>}
          {view.folder === 'drafts' ? <MailDrafts bn={bn} account={account} revision={revision} onOpen={id => openEditor({kind:'draft', id})} />
            : <MailboxList key={JSON.stringify(view)} account={account} bn={bn} folder={view.folder} query={view.query} unread={view.unread} revision={revision}
                onSearch={query => update({...view, query})} onUnread={() => update({...view, unread:!view.unread})} onOpen={setReader} act={act} purged={purged} onPurge={setPurge} />}
        </section>
      </div>}
    {reader && <MailReader key={reader.id} bn={bn} account={account} id={reader.id} source={reader.source} expectedThread={reader.expectedThread} onLinkedOpen={clearRequest} onClose={() => { setReader(null); if (linked) clearRequest() }} onChange={refresh} onCompose={(kind, message) => openEditor({kind, message})}
      onAct={(action, mail) => { setReader(null); void act(action, [mail]) }} onPurge={mail => { setReader(null); setPurge({ ids: [mail.id], subject: mail.subject }) }}
      jobCards={jobs.cards} onJobs={openJobs} onTrackJob={(mail,input) => jobs.setBook(trackJobMail(account,mail,input))}
      onMoved={msg => { setReader(null); refresh(); say(msg) }} />}
    {guard && <TrashGuard guard={guard} bn={bn} email={account.email} />}
    {purge && <PurgeDialog account={account} bn={bn} request={purge} connecting={access.connecting} authError={access.error} onAllow={() => access.allow(purge)}
      onClose={() => { access.cancel(); setPurge(null) }} onDone={({ done, failed, kept, error }) => {
        const n = (value: number) => value.toLocaleString(bn ? 'bn-BD' : 'en-GB'), missed = failed.length
        setPurge(null); setPurged(prev => new Set([...prev, ...done])); refresh()
        say([done.length > 0 && (bn ? `${n(done.length)}টি চিঠি চিরতরে মোছা হয়েছে।` : `${n(done.length)} ${done.length === 1 ? 'message' : 'messages'} deleted forever.`),
          kept.length > 0 && (bn ? `${n(kept.length)}টি আর ট্র্যাশে নেই, তাই রাখা হয়েছে।` : `${n(kept.length)} no longer in Trash, so kept.`),
          missed > 0 && (bn ? `${n(missed)}টি মোছা যায়নি।` : `${n(missed)} could not be deleted.`), !!error && problem(error, bn)].filter(Boolean).join(' '), missed > 0)
      }} />}
    <MailToast toast={toast} bn={bn} act={act} onDismiss={dismiss} />
    {seed && <MailComposer bn={bn} account={account} seed={seed} initialFields={restoring ? unsent : undefined} onInterrupted={interrupted}
      onDiscard={() => { if (restoring) clearCopy() }} onWriteStart={() => { if (restoring) clearCopy() }} onClose={() => setSeed(null)}
      onSent={() => { refresh(); void replies.sync(); setNotice(bn ? 'Gmail এই অ্যাকাউন্ট থেকে মেইল পাঠানোর অনুরোধ গ্রহণ করেছে।' : 'Gmail accepted the message from this account.') }}
      onSaved={() => { refresh(); setNotice(bn ? 'এই Gmail অ্যাকাউন্টে ড্রাফট সংরক্ষিত হয়েছে।' : 'Draft saved in this Gmail account.') }} />}
  </>
}

function Postroom() {
  const bn = useSettingsStore(s => s.language === 'bn')
  const state = useSyncExternalStore(subscribe, snapshot, () => empty)
  const [accountsOpen, setAccountsOpen] = useState(false), [support, setSupport] = useState<string | null>('…')
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const connecting = useRef<object | null>(null), views = useRef(new Map<string, View>())
  const recovery = useRef<RecoveryBook>(new Map())
  const active = state.active
  const params = useSearchParams(), request = params.get('followUp'), router = useRouter()
  const showReplies = request === null && params.get('view') === 'replies'
  const linked = useTaskStore(s => request ? s.tasks.find(t => t.id === request)?.mailFollowUp?.source : undefined)
  const target = linked && state.accounts.find(entry => entry.account.id === linked.accountId)
  const clearRequest = useCallback(() => { if (new URLSearchParams(window.location.search).has('followUp')) router.replace('/mail/', { scroll: false }) }, [router])

  useEffect(() => {
    if (target?.connected && target.account.id !== active?.id) gmailAuth.switchAccount(target.account.id)
  }, [target, active?.id])

  useEffect(() => {
    gmailAuth.hydrate(); setSupport(gmailUnavailable())
    const book = recovery.current
    return () => { book.clear(); if (connecting.current) gmailAuth.cancelConnect(); connecting.current = null }
  }, [])
  useEffect(() => {
    for (const [id, value] of recovery.current) if (!state.accounts.some(e => e.account.id === id && e.account.email === value.email)) recovery.current.delete(id)
    const kept = new Set(state.accounts.map(e => accountKey(e.account)))
    for (const key of views.current.keys()) if (!kept.has(key)) views.current.delete(key)
  }, [state.accounts])
  const waitingPurge = useRef<PurgeRequest | null>(null)
  const resumed = useCallback(() => { waitingPurge.current = null }, [])
  async function connect(expected?: MailAccount, purge?: PurgeRequest) {
    if (connecting.current || support) return
    const ticket = {}; connecting.current = ticket; setBusy(true); setError('')
    try {
      waitingPurge.current = purge ?? null
      await gmailAuth.connect(expected, { permanentDelete: !!purge })
      if (ticket === connecting.current) setAccountsOpen(false)
    } catch (err) { if (ticket === connecting.current) { waitingPurge.current = null; setError(problem(err, bn)) } }
    finally { if (ticket === connecting.current) { connecting.current = null; setBusy(false) } }
  }
  function cancel() {
    if (connecting.current) gmailAuth.cancelConnect()
    connecting.current = null; waitingPurge.current = null; setBusy(false); setError(''); setAccountsOpen(false)
  }
  function accounts() { setError(''); setAccountsOpen(true) }
  function switchTo(account: MailAccount, connected: boolean) {
    if (!connected) { void connect(account); return }
    if (gmailAuth.switchAccount(account.id)) { setError(''); setAccountsOpen(false) }
    else setError(bn ? 'সেশনের মেয়াদ শেষ। ঠিকানাটি আবার যুক্ত করুন।' : 'This session has ended. Reconnect the address to open it.')
  }
  function forget(account: MailAccount) {
    views.current.delete(accountKey(account)); recovery.current.delete(account.id)
    try {
      try { eraseJobs(account) } finally {
        try { forgetReplyChecks(account) } finally { gmailAuth.disconnect(account.id) }
      }
      setError('')
    }
    catch (err) { setError(problem(err, bn)) }
  }
  return <section className="post-theme postroom" lang={bn ? 'bn' : 'en'} aria-labelledby="postroom-title">
    <div className="post-wrap">
      <header className={`post-masthead${active ? ' post-masthead--active' : ''}`}><div className="post-mast-copy"><p className="post-byline"><span className="post-mark" aria-hidden="true"><Mail size={14} /></span><span lang="en">SELFSYNC</span><span className="post-rule" aria-hidden="true" /><span className="post-byline-caption">{bn ? 'ব্যক্তিগত চিঠিপত্র' : 'Personal correspondence'}</span></p>
        <h1 id="postroom-title">{bn ? 'ডাকঘর' : 'Postroom'}<span className="post-stop" aria-hidden="true">.</span></h1></div>
        {active ? <button type="button" className="post-identity" aria-haspopup="dialog" aria-label={bn ? 'অ্যাকাউন্ট পরিচালনা' : 'Manage accounts'} onClick={accounts}>
          <span className="post-avatar is-current" aria-hidden="true">{active.email.slice(0,1).toLocaleUpperCase()}</span>
          <span className="post-account-type"><small>{bn ? 'সক্রিয় মেইলবক্স' : 'Active mailbox'}</small><b dir="ltr">{active.email}</b></span><ChevronDown size={17} aria-hidden="true" />
        </button> : <Seal />}
      </header>
      {request !== null && (!linked || linked.accountId !== active?.id) ? <section className="post-recovery" aria-live="polite">
        <h2>{bn ? 'ফলো-আপের কথোপকথন' : 'Follow-up conversation'}</h2>
        <p>{!linked ? (bn ? 'এই ডিভাইসে কাজটির কোনো মেইল লিংক নেই।' : 'This task has no conversation link on this device.')
          : target ? (bn ? `চিঠিটি ${target.account.email} মেইলবক্সে।` : `This conversation belongs to ${target.account.email}.`)
          : (bn ? 'মূল Gmail অ্যাকাউন্টটি ডাকঘরে যুক্ত করে কাজটি থেকে আবার খুলুন। অন্য মেইলবক্সে চিঠিটি খোঁজা হবে না।' : 'Add the original Gmail account in Postroom, then reopen the task. No other mailbox will be searched.')}</p>
        {support && support !== '…' && <p role="status">{support}</p>}
        {error && <p role="alert" className="post-notice post-notice--error">{error}</p>}
        <div className="post-tool-row">{target && !target.connected && <button type="button" className="post-btn post-btn--ink" disabled={busy || !!support} onClick={() => void connect(target.account)}>{bn ? 'এই মেইলবক্স আবার যুক্ত করুন' : 'Reconnect this mailbox'}</button>}
          <button type="button" className="post-btn" onClick={() => { cancel(); clearRequest() }}>{bn ? 'মেইলবক্সে ফিরুন' : 'Back to mailbox'}</button></div></section>
       : active ? <Workspace key={`${state.epoch}:${active.id}`} account={active} bn={bn} initial={views.current.get(accountKey(active)) || inbox} remember={view => views.current.set(accountKey(active), view)} recovery={recovery.current} linked={linked} clearRequest={clearRequest} showReplies={showReplies}
          access={{ resume: waitingPurge.current, connecting: busy, error, allow: request => void connect(active, request), cancel, resumed }} />
        : <>
          <div className="post-welcome"><div className="post-intro"><span className="post-eyebrow">{bn ? 'নিজস্ব মেইল ডেস্ক' : 'Your mail desk'}</span>
            <h2>{bn ? 'এক ডেস্কে, আলাদা মেইলবক্স।' : 'One desk. Separate mailboxes.'}</h2>
            <p>{bn ? 'একাধিক Gmail থেকে চিঠি পড়ুন, উত্তর লিখুন আর অপ্রয়োজনীয় মেইল গুছিয়ে নিন। যে ঠিকানা খোলা, প্রতিটি কাজ হবে শুধু সেই ঠিকানায়।' : 'Read, reply, and clear the mail you no longer need. Switch addresses without mixing their messages or drafts.'}</p>
            <div className="post-tool-row"><button type="button" className="post-btn post-btn--ink" disabled={!!support || busy} onClick={() => void connect()}><MailPlus size={18} aria-hidden="true" />{busy ? (bn ? 'Google-এর অপেক্ষায়…' : 'Waiting for Google…') : (bn ? 'Gmail যুক্ত করুন' : 'Connect Gmail')}</button>
               <button type="button" className="post-btn" aria-haspopup="dialog" aria-label={bn ? 'অ্যাকাউন্ট পরিচালনা' : 'Manage accounts'} onClick={accounts}><UsersRound size={17} aria-hidden="true" />{bn ? 'আমার ঠিকানা' : 'My accounts'}</button>
              {busy && !accountsOpen && <button className="post-text-btn" type="button" onClick={cancel}>{bn ? 'বাতিল' : 'Cancel'}</button>}
            </div>
          </div><div className="post-art-panel"><EnvelopeArt /><span className="post-edition" lang="en">SS / CORRESPONDENCE</span></div></div>
          {showReplies && <p className="post-notice">{bn ? 'নতুন উত্তর দেখতে অপেক্ষমাণ ফলো-আপের Gmail অ্যাকাউন্টটি যুক্ত করুন।' : 'Connect the Gmail account linked to your waiting follow-ups to check for replies.'}</p>}
          {support && support !== '…' && <p role="status" className="post-notice">{support}</p>}
          {recovery.current.size > 0 && <p role="status" className="post-notice">{bn ? 'অসমাপ্ত লেখা আছে। এই পর্দা না ছেড়ে একই Gmail আবার যুক্ত করলে তা ফিরে পাবেন।' : 'Unsent text is waiting in memory. Reconnect the same address before leaving this screen to recover it.'}</p>}
          {error && !accountsOpen && <p role="alert" className="post-notice post-notice--error">{error}</p>}
          <div className="post-guide"><div><span className="post-eyebrow">{bn ? 'কীভাবে কাজ করে' : 'Desk notes'}</span><h3>{bn ? 'আপনার নিয়ন্ত্রণে' : 'You stay in control'}</h3></div><ol>
            <li><span aria-hidden="true">01</span><p>{bn ? 'পড়ার মতো চিঠি খুললে সেটি পঠিত হয়। বাইরের ছবি ও ট্র্যাকিং পিক্সেল লোড হয় না।' : 'Opening a readable letter marks it read. Remote images and tracking pixels stay off.'}</p></li>
            <li><span aria-hidden="true">02</span><p>{bn ? 'মেইল পাঠানোর আগে প্রেরক ও প্রাপক দেখুন। Gmail-এর অনুমতি Drive ব্যাকআপ থেকে আলাদা।' : 'See the sending address before you send. Gmail permission is separate from Drive backup.'}</p></li>
            <li><span aria-hidden="true">03</span><p>{bn ? 'মোছা চিঠি আগে Trash-এ যায়, সাথে সাথে ফেরানোও যায়। Trash থেকে চিরতরে মুছতে আলাদা অনুমতি ও নিশ্চিতকরণ লাগে।' : 'Deleted mail goes to Trash first, and you can undo it. Deleting it forever takes a separate permission and a confirmation.'}</p></li>
          </ol></div>
        </>}
      <footer className="post-footer"><span lang="en">SELFSYNC / POSTROOM</span><a href="https://myaccount.google.com/connections" target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{bn ? 'Google-এর অনুমতি' : 'Google permissions'}<ArrowUpRight size={13} aria-hidden="true" /></a></footer>
    </div>
    {accountsOpen && <MailAccounts bn={bn} accounts={state.accounts} active={active} onClose={cancel} pending={busy} blocked={support} error={error} onAdd={() => void connect()} onSwitch={switchTo} onRemove={forget} />}
  </section>
}

export default function PostroomPage() {
  return <Suspense fallback={<p role="status">Postroom / ডাকঘর</p>}><Postroom /></Suspense>
}
