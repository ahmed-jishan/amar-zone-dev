'use client'

import { useEffect, useRef, useState } from 'react'
import { ExternalLink, KeyRound, Trash2 } from 'lucide-react'
import { gmailAuth, type MailAccount } from '@/lib/mail/gmailAuth'
import { deleteForever, EMPTY_TRASH_LIMIT, listTrash, type DeleteResult } from '@/lib/mail/mailActions'
import { problem, subjectLine } from './mailFormat'
import PostDialog from './PostDialog'

/** ids 'all' means everything in Trash, counted when the dialog opens. */
export type PurgeRequest = { ids: readonly string[] | 'all'; subject?: string }

export default function PurgeDialog({ account, bn, request, connecting, authError, onAllow, onClose, onDone }: {
  account: MailAccount; bn: boolean; request: PurgeRequest; connecting: boolean; authError: string
  onAllow: () => void; onClose: () => void; onDone: (result: DeleteResult) => void
}) {
  const [allowed] = useState(() => { try { return gmailAuth.canDeleteForever(account) } catch { return false } })
  const [ids, setIds] = useState<readonly string[] | null>(request.ids === 'all' ? null : request.ids), [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false), [progress, setProgress] = useState(0), [error, setError] = useState('')
  const job = useRef<AbortController | null>(null)
  const n = (value: number) => value.toLocaleString(bn ? 'bn-BD' : 'en-GB')
  const all = request.ids === 'all'

  useEffect(() => {
    const controller = new AbortController(); job.current = controller
    if (all && allowed) void listTrash(account, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) { setIds(result.ids); setMore(result.more) }
    }).catch(err => { if (!controller.signal.aborted) setError(problem(err, bn)) })
    return () => controller.abort()
  }, [account, all, allowed, bn])

  async function purge() {
    const signal = job.current?.signal
    if (busy || !ids?.length || !signal) return
    setBusy(true); setError('')
    try {
      const result = await deleteForever(account, ids, { signal, onProgress: done => { if (!signal.aborted) setProgress(done) } })
      if (!signal.aborted) onDone(result)
    } catch (err) { if (!signal.aborted) { setError(problem(err, bn)); setBusy(false) } }
  }

  const count = ids?.length ?? 0
  const title = !allowed ? (bn ? 'মুছতে Google-এর অনুমতি লাগবে' : 'Google permission needed')
    : all ? (bn ? 'ট্র্যাশ খালি করবেন?' : 'Empty Trash?')
    : count === 1 ? (bn ? 'চিরতরে মুছবেন?' : 'Delete forever?') : (bn ? `${n(count)}টি চিঠি চিরতরে মুছবেন?` : `Delete ${n(count)} messages forever?`)
  return <PostDialog title={title} caption={account.email} bn={bn} onClose={() => { if (!busy) onClose() }}>
    <div className="post-dialog-pad post-ask">
      {!allowed ? <>
        <p>{bn ? 'চিরতরে মোছার জন্য Gmail একটি বাড়তি অনুমতি চায়। Google-এর পর্দায় একই অ্যাকাউন্ট বেছে অনুমতি দিন। এরপর মোছার আগে আরেকবার নিশ্চিত করতে বলা হবে।'
          : 'Gmail needs one more permission before an app can delete mail permanently. Choose this same account on Google’s screen. You will confirm once more before anything is deleted.'}</p>
        {authError && <p role="alert" className="post-notice post-notice--error">{authError}</p>}
        <div className="post-ask-actions">
          <button type="button" className="post-btn post-btn--ink" disabled={connecting} onClick={onAllow}><KeyRound size={16} aria-hidden="true" />{connecting ? (bn ? 'Google-এর অপেক্ষায়…' : 'Waiting for Google…') : (bn ? 'Google-এ অনুমতি দিন' : 'Continue to Google')}</button>
          {authError && <a className="post-btn" href={`https://mail.google.com/mail/?authuser=${encodeURIComponent(account.email)}#trash`} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{bn ? 'Gmail-এ ট্র্যাশ খুলুন' : 'Open Trash in Gmail'}<ExternalLink size={15} aria-hidden="true" /></a>}
          <button type="button" className="post-btn" onClick={onClose}>{bn ? 'বাতিল' : 'Cancel'}</button>
        </div>
      </> : <>
        {request.subject !== undefined && <p className="post-ask-subject" dir="auto">{subjectLine(request.subject, bn)}</p>}
        <p role="status">{busy ? (bn ? `মোছা হচ্ছে: ${n(progress)} / ${n(count)}` : `Deleting: ${n(progress)} of ${n(count)}`)
          : !ids ? (error ? '' : bn ? 'ট্র্যাশের চিঠি গোনা হচ্ছে…' : 'Counting messages in Trash…')
          : !count ? (bn ? 'ট্র্যাশ ইতিমধ্যে খালি।' : 'Trash is already empty.')
          : bn ? `${all ? `ট্র্যাশের ${n(count)}টি চিঠি মুছে যাবে। ` : ''}এগুলো আর কোনোভাবেই ফেরানো যাবে না।` : `${all ? `${n(count)} ${count === 1 ? 'message' : 'messages'} will be deleted. ` : ''}This cannot be undone.`}</p>
        {more && !busy && <p className="post-smallprint">{bn ? `একবারে সর্বোচ্চ ${n(EMPTY_TRASH_LIMIT)}টি মোছা যায়। বাকিগুলোর জন্য আবার চালান।` : `Up to ${n(EMPTY_TRASH_LIMIT)} are deleted at a time. Run it again for the rest.`}</p>}
        {busy && <progress className="post-progress" max={count} value={progress} aria-label={bn ? 'মোছার অগ্রগতি' : 'Deletion progress'} />}
        {error && <p role="alert" className="post-notice post-notice--error">{error}</p>}
        <div className="post-ask-actions">
          <button type="button" className="post-btn post-btn--destroy" disabled={busy || !count} onClick={() => void purge()}><Trash2 size={16} aria-hidden="true" />{bn ? 'চিরতরে মুছুন' : 'Delete forever'}</button>
          <button type="button" className="post-btn" disabled={busy} onClick={onClose}>{bn ? 'বাতিল' : 'Cancel'}</button>
        </div>
      </>}
    </div>
  </PostDialog>
}
