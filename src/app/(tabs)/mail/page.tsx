'use client'

import { useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { Mail, ShieldCheck, Trash2, Undo2 } from 'lucide-react'
import { gmailAuth, gmailUnavailable, type MailAccount } from '@/lib/mail/gmailAuth'
import {
  GMAIL_PRESETS, continueGmailOperation, getGmailHistory, getProtectedSenders, mailWriteDisabled,
  previewGmail, setProtectedSender, trashGmailMatches, type GmailPreview, type MailHistory, type MailProgress,
} from '@/lib/mail/gmailCleaner'

const card = 'rounded-2xl border border-[rgba(var(--border),0.6)] bg-[rgba(var(--border),0.07)] p-4 sm:p-5'
const muted = 'text-sm leading-6 text-[rgb(var(--muted))]'
const button = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[rgba(var(--border),0.7)] px-4 py-2 text-sm font-semibold disabled:opacity-50'
const primary = `${button} border-transparent bg-blue-600 text-white`
const message = (err: unknown) => err instanceof Error ? err.message : 'The request did not finish.'
type Job = { signal: AbortSignal; onProgress: (progress: MailProgress) => void }

export default function MailCleanerPage() {
  const [support, setSupport] = useState<string | null>('Checking availability...')
  const [readOnly, setReadOnly] = useState<string | null>(null)
  const [account, setAccount] = useState<MailAccount | null>(null)
  const [selected, setSelected] = useState<string>(GMAIL_PRESETS[0].id)
  const [preview, setPreview] = useState<GmailPreview | null>(null)
  const [senders, setSenders] = useState<string[]>([]), [address, setAddress] = useState('')
  const [history, setHistory] = useState<MailHistory[]>([]), [revision, setRevision] = useState(0)
  const [storeError, setStoreError] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(''), [stopping, setStopping] = useState(false)
  const [progress, setProgress] = useState<MailProgress | null>(null)
  const active = useRef<{ controller: AbortController; name: string } | null>(null)
  const mounted = useRef(false)

  useEffect(() => {
    mounted.current = true
    setSupport(gmailUnavailable()); setReadOnly(mailWriteDisabled()); setAccount(gmailAuth.current())
    return () => {
      mounted.current = false
      active.current?.controller.abort()
      if (active.current?.name === 'Connecting') gmailAuth.disconnect()
    }
  }, [])

  useEffect(() => {
    if (!account) { setHistory([]); setSenders([]); setStoreError(''); return }
    const reload = () => {
      try {
        setHistory(getGmailHistory(account)); setSenders(getProtectedSenders(account)); setStoreError('')
      } catch (err) { setHistory([]); setSenders([]); setStoreError(message(err)) }
    }
    const changed = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith('selfsync-gmail-')) { setPreview(null); reload() }
    }
    const expire = () => {
      if (gmailAuth.current() !== account) {
        setAccount(null); setPreview(null); setNotice('Gmail session ended. Reconnect the same account to access its history.')
      }
    }
    reload()
    const timer = setTimeout(expire, Math.max(0, gmailAuth.expiresAt() - Date.now() + 1))
    window.addEventListener('storage', changed); window.addEventListener('focus', expire)
    return () => { clearTimeout(timer); window.removeEventListener('storage', changed); window.removeEventListener('focus', expire) }
  }, [account, revision])

  async function perform(name: string, task: (job: Job) => Promise<void>) {
    if (active.current) return
    const controller = new AbortController()
    active.current = { name, controller }
    setBusy(name); setStopping(false); setError(''); setNotice(''); setProgress(null)
    try {
      await task({ signal: controller.signal, onProgress: p => { if (mounted.current && !controller.signal.aborted) setProgress(p) } })
    } catch (err) {
      if (mounted.current && !controller.signal.aborted) setError(message(err))
    } finally {
      active.current = null
      if (mounted.current) {
        if (controller.signal.aborted) setNotice(name === 'Connecting' ? 'Gmail sign-in cancelled. No mailbox was connected.' : 'Stopped. Check the operation history for any requests already sent.')
        setAccount(gmailAuth.current()); setRevision(n => n + 1); setBusy(''); setStopping(false); setProgress(null)
      }
    }
  }

  function connect() {
    setPreview(null); setAccount(null); setAddress('')
    void perform('Connecting', async () => { await gmailAuth.connect() })
  }

  function stop() {
    active.current?.controller.abort()
    if (active.current?.name === 'Connecting') gmailAuth.disconnect()
    setStopping(true)
  }

  function review() {
    if (!account) return
    setPreview(null)
    void perform('Previewing', async job => {
      const snapshot = await previewGmail(account, selected, job)
      if (mounted.current && !job.signal.aborted) setPreview(snapshot)
    })
  }

  function move() {
    const snapshot = preview
    if (!snapshot || !window.confirm(`Move up to ${snapshot.entries.length} reviewed messages in ${snapshot.account.email} to Gmail Trash? Changed or newly protected messages will be skipped. Gmail normally deletes Trash after 30 days.`)) return
    setPreview(null)
    void perform('Moving', async job => { await trashGmailMatches(snapshot, job) })
  }

  function resume(item: MailHistory, action: 'retry' | 'undo') {
    if (!account) return
    const prompt = action === 'retry' ? `Retry only the remaining IDs from this ${item.total}-message review?` : 'Stop this cleanup and undo only messages still in Trash with its recovery label?'
    if (!window.confirm(`${account.email}: ${prompt}`)) return
    setPreview(null)
    void perform(action === 'undo' ? 'Undoing' : 'Retrying', async job => { await continueGmailOperation(account, item.id, action, job) })
  }

  function protect(sender: string, value: boolean) {
    if (!account) return
    setPreview(null)
    void perform('Updating sender list', async () => { await setProtectedSender(account, sender, value); if (mounted.current) setAddress('') })
  }

  const cannotWrite = Boolean(busy || readOnly || storeError)
  const visible = preview && preview.account.id === account?.id && preview.account.email === account.email && preview.presetId === selected ? preview : null
  return (
    <main className="mx-auto max-w-[740px] space-y-4 px-4 pb-28 pt-6 text-[rgb(var(--fg))]">
      <header className="flex items-center gap-3">
        <div className="rounded-2xl bg-blue-500/15 p-3 text-blue-500"><Mail aria-hidden size={24} /></div>
        <div><h1 className="text-xl font-bold">Mail Cleaner</h1><p className={muted}>Review a Gmail search before changing anything.</p></div>
      </header>

      {!account ? <section className={card}>
        <h2 className="font-bold">Optional Gmail access</h2>
        <p className={`mt-2 ${muted}`}>This tab requests Gmail modify permission separately from Drive backup. The cleaner reads labels, senders and sample subjects, not message bodies or attachments. It never permanently deletes messages.</p>
        <p className={`mt-2 ${muted}`}>A confirmed cleanup adds a hidden recovery label in Gmail. Undo uses it together with a record on this device. An empty label can remain after Undo. Reconnect the same mailbox after closing or refreshing this tab.</p>
        {support && <p className="mt-3 text-sm font-medium" role="status">{support}</p>}
        <button type="button" className={`mt-4 ${primary}`} disabled={!!busy || !!support} onClick={connect}>Connect Gmail</button>
      </section> : <>
        <section className={`${card} flex flex-wrap items-center justify-between gap-2`}>
          <div className="min-w-0"><h2 className="text-xs font-bold uppercase tracking-wide text-[rgb(var(--muted))]">Mailbox for this tab</h2><p className="break-all font-semibold">{account.email}</p></div>
          <div className="flex flex-wrap gap-2"><button className={button} disabled={!!busy} onClick={connect}>{Capacitor.getPlatform() === 'android' ? 'Reconnect Gmail' : 'Switch account'}</button>
            <button className={button} disabled={!!busy} onClick={() => { gmailAuth.disconnect(); setAccount(null); setPreview(null); setError(''); setAddress(''); setNotice('Disconnected from this tab. To revoke Google permissions, use your Google Account settings.') }}>Disconnect</button></div>
        </section>

        <section className={card}>
          <h2 className="font-bold">1. Choose a search</h2>
          <div className="mt-3 flex flex-wrap gap-2">{GMAIL_PRESETS.map(preset => <button key={preset.id} type="button" aria-pressed={selected === preset.id} disabled={!!busy}
            onClick={() => { setSelected(preset.id); setPreview(null); setError('') }} className={`${button} ${selected === preset.id ? 'border-blue-500 bg-blue-500/10' : ''}`}>{preset.title}</button>)}</div>
          <p className={`mt-3 ${muted}`}>Search: <code>{GMAIL_PRESETS.find(p => p.id === selected)?.query}</code>. Starred, Important, sent, draft, trashed and protected-sender messages are excluded. Unknown senders are skipped.</p>
          <details className="mt-3 rounded-xl border border-[rgba(var(--border),0.5)] p-3">
            <summary className="cursor-pointer text-sm font-semibold"><ShieldCheck className="mr-1 inline" size={17} aria-hidden /> Protected senders ({senders.length})</summary>
            <p className={`mt-2 ${muted}`}>Protect an exact From address. Changing this list clears the preview.</p>
            <form className="mt-2 flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); protect(address, true) }}>
              <input type="email" required aria-label="Sender email address" placeholder="sender@example.com" value={address} disabled={cannotWrite} onChange={e => setAddress(e.target.value)} className="min-w-0 flex-1 rounded-xl border border-[rgba(var(--border),0.6)] bg-transparent px-3 py-2 text-sm" />
              <button className={button} disabled={cannotWrite || !address.trim()}>Protect</button>
            </form>
            {senders.map(sender => <div key={sender} className="mt-2 flex items-center justify-between gap-2"><span className="break-all text-sm">{sender}</span><button className={button} disabled={cannotWrite} onClick={() => protect(sender, false)} aria-label={`Stop protecting ${sender}`}>Remove</button></div>)}
          </details>
          <button type="button" className={`mt-4 ${primary}`} disabled={!!busy || !!storeError} onClick={review}>{visible ? 'Refresh preview' : 'Preview eligible messages'}</button>
        </section>

        {visible && <section className={card}>
          <h2 className="font-bold">2. Review {visible.entries.length.toLocaleString()} eligible messages</h2>
          <p className={`mt-1 break-words ${muted}`}>{visible.account.email}: <code>{visible.query}</code></p>
          <p className={`mt-2 ${muted}`}>Checked {visible.scanned.toLocaleString()} IDs; {(visible.scanned - visible.entries.length).toLocaleString()} excluded. {visible.limited ? 'Limited to the first 2,000 listed IDs. Later results are not included.' : 'No later matches will be added to this review.'}</p>
          {visible.samples.length > 0 && <><h3 className="mt-3 text-sm font-semibold">Sample from these eligible IDs</h3><ul className="mt-1 divide-y divide-[rgba(var(--border),0.5)]">{visible.samples.map(sample => <li key={sample.id} className="py-2"><p className="break-words text-sm" dir="auto">{sample.subject}</p><p className="break-all text-xs text-[rgb(var(--muted))]">{sample.sender}</p></li>)}</ul></>}
          <p className={muted}>Only these IDs are rechecked. Messages changed since review are skipped. Gmail has no atomic check against edits made at the same instant. Gmail normally empties Trash after 30 days.</p>
          <button type="button" className={`mt-3 ${button} bg-red-600 text-white`} disabled={cannotWrite || !visible.entries.length} onClick={move}><Trash2 size={16} aria-hidden /> Move reviewed messages to Trash</button>
        </section>}

        <section className={card}>
          <h2 className="font-bold">Cleanup history</h2>
          <p className={`mt-1 ${muted}`}>For this mailbox on this device. Only IDs, label state and operation details are saved, not subjects or bodies. Clearing site data loses Undo. Do not remove a recovery label while you need Undo.</p>
          {!history.length && !storeError && <p className={`mt-2 ${muted}`}>No saved cleanups for this mailbox.</p>}
          {history.map(item => <article key={item.id} className="mt-3 border-t border-[rgba(var(--border),0.5)] pt-3">
            <h3 className="text-sm font-semibold">{item.title}: {item.total.toLocaleString()} reviewed</h3>
            <p className="text-xs text-[rgb(var(--muted))]">{new Date(item.created).toLocaleString()}</p>
            <p className={`mt-1 ${muted}`}>{item.moved} moved, {item.restored} restored, {item.ready} not yet sent, {item.skipped} skipped, {item.changed} changed or missing.</p>
            {item.uncertain > 0 && <p className="text-sm font-semibold">{item.uncertain} unverified. Retry or Undo checks the recovery label, not just Trash.</p>}
            <div className="mt-2 flex flex-wrap gap-2">{item.canRetry && <button className={button} disabled={cannotWrite} onClick={() => resume(item, 'retry')}>Retry reviewed cleanup</button>}
              {(item.canUndo || item.canRetry) && <button className={button} disabled={cannotWrite} onClick={() => resume(item, 'undo')}><Undo2 size={16} aria-hidden />{item.canUndo ? 'Undo / check' : 'Stop remaining cleanup'}</button>}</div>
          </article>)}
        </section>
      </>}

      {busy && <section className={card} aria-label="Current operation"><p role="status" className="text-sm font-medium">{stopping ? 'Stopping after the current request...' : progress?.phase || busy}{progress && !stopping ? `: ${progress.done}${progress.total ? ` / ${progress.total}` : ''}` : ''}</p>
        {progress && progress.total > 0 && <progress aria-label={progress.phase} value={progress.done} max={progress.total} className="mt-2 w-full" />}
        <button type="button" className={`mt-2 ${button}`} disabled={stopping} onClick={stop}>Stop</button></section>}
      {account && readOnly && <p className={card} role="status">{readOnly}</p>}
      {storeError && <p className={card} role="alert">Device history or protection rules are unavailable. No changes can be made. {storeError}</p>}
      {notice && <p className={card} role="status">{notice}</p>}
      {error && <p className={card} role="alert">{error}</p>}
    </main>
  )
}
