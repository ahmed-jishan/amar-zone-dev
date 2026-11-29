'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, RefreshCw, Trash2 } from 'lucide-react'
import { Modal } from '@/components/shared/Modal'
import { saveTextFile } from '@/lib/native/fileSave'
import { syncManager } from '@/lib/sync/sync-manager'
import type { GDriveBackupFile } from '@/lib/sync/gdrive-auth'
import type { ApplyStrategy, RestoreReview } from '@/lib/sync/restore-review'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import RestoreReviewPanel from './RestoreReviewPanel'

type Selection = { file: GDriveBackupFile; deletion?: ReturnType<typeof syncManager.reviewDeletion> }

export default function BackupListDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const bn = useSettingsStore(s => s.language === 'bn')
  const [backups, setBackups] = useState<GDriveBackupFile[] | null>(null)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [review, setReview] = useState<RestoreReview | null>(null)
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState<'reading' | 'applying' | null>(null)
  const request = useRef<AbortController | null>(null)
  const begin = useCallback(() => {
    request.current?.abort()
    request.current = new AbortController()
    return request.current.signal
  }, [])

  const load = useCallback(async () => {
    const signal = begin()
    setBusy('reading'); setMessage(''); setBackups(null)
    try {
      const files = await syncManager.listBackups()
      if (!signal.aborted) setBackups(files)
    } catch (err) {
      if (!signal.aborted) setMessage(err instanceof Error ? err.message : 'Could not read Backup History.')
    } finally { if (!signal.aborted) setBusy(null) }
  }, [begin])

  useEffect(() => {
    if (open) void load()
    return () => request.current?.abort()
  }, [open, load])

  const cancel = () => {
    request.current?.abort(); selection?.deletion?.cancel(); review?.cancel()
    setSelection(null); setReview(null); setPassword(''); setBusy(null); setMessage('')
  }

  const choose = (file: GDriveBackupFile, deleting: boolean) => {
    const signal = begin()
    setSelection({ file, deletion: deleting ? syncManager.reviewDeletion(file, signal) : undefined })
    setReview(null); setPassword(''); setMessage('')
  }

  const preview = async () => {
    if (!selection || !password || busy) return
    const signal = begin()
    setBusy('reading'); setMessage(''); setPassword('')
    try {
      const next = await syncManager.previewBackup(selection.file.id, password, signal)
      if (!signal.aborted) setReview(next)
    } catch (err) {
      if (!signal.aborted) setMessage(err instanceof Error ? err.message : 'Cannot preview this backup.')
    } finally { if (!signal.aborted) setBusy(null) }
  }

  const confirm = async (strategy?: ApplyStrategy) => {
    const signal = request.current?.signal
    if (busy || !selection || !signal || signal.aborted) return
    setBusy('applying'); setMessage('')
    try {
      if (selection.deletion) {
        await selection.deletion.confirm()
        if (!signal.aborted) {
          setBackups(items => items?.filter(item => item.id !== selection.file.id) ?? null)
          setMessage(bn ? 'নির্বাচিত কপিটি ড্রাইভ থেকে মুছে ফেলা হয়েছে।' : 'The selected copy was deleted from Drive.')
          setSelection(null)
        }
      } else if (review && strategy) {
        await review.confirm(strategy)
        window.location.reload()
      }
    } catch (err) {
      if (!signal.aborted) {
        setSelection(null); setReview(null)
        setMessage(err instanceof Error ? err.message : 'The requested action did not complete.')
      }
    } finally { if (!signal.aborted) setBusy(null) }
  }

  const download = async (file: GDriveBackupFile) => {
    const signal = begin()
    setBusy('reading'); setMessage('')
    try {
      const raw = await syncManager.downloadRawBackup(file.id)
      signal.throwIfAborted()
      const result = await saveTextFile(file.name, raw, 'application/json;charset=utf-8')
      if (!signal.aborted) setMessage(`${bn ? 'ফাইল সেভের অনুরোধ করা হয়েছে' : 'File save requested'}: ${result.filename}`)
    } catch (err) {
      if (!signal.aborted) setMessage(err instanceof Error ? err.message : 'Download failed.')
    } finally { if (!signal.aborted) setBusy(null) }
  }

  const close = () => { if (busy !== 'applying') { cancel(); onClose() } }
  return <Modal open={open} onClose={close} title={bn ? 'ড্রাইভ ব্যাকআপের তালিকা' : 'Drive Backup History'}>
    <div className="space-y-3 text-sm" data-modal-open="true">
      {message && <p role="status" className="rounded-xl bg-[var(--st-surface-2)] p-3">{message}</p>}
      {busy === 'reading' && <p role="status">{bn ? 'পড়া হচ্ছে…' : 'Reading...'}</p>}
      {!selection ? <>
        <button type="button" onClick={load} disabled={!!busy} className="btn-ghost flex items-center gap-2"><RefreshCw size={15} />{bn ? 'তালিকা রিফ্রেশ' : 'Refresh List'}</button>
        {backups?.length === 0 && <p>{bn ? 'এই অ্যাকাউন্টে কোনো ব্যাকআপ পাওয়া যায়নি।' : 'No backups found in this Drive account.'}</p>}
        {backups?.map(file => <div key={file.id} className="rounded-2xl border border-[var(--st-border)] p-3">
          <p className="break-all font-semibold">{file.name}</p>
          {file.modifiedTime && <p className="st-cloud-sub">{new Date(file.modifiedTime).toLocaleString()}</p>}
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={!!busy} onClick={() => choose(file, false)} className="btn-primary text-xs">{bn ? 'রিস্টোরের প্রিভিউ' : 'Preview Restore'}</button>
            <button type="button" disabled={!!busy} onClick={() => download(file)} className="btn-ghost" aria-label={`${bn ? 'ডাউনলোড' : 'Download'} ${file.name}`}><Download size={16} /></button>
            <button type="button" disabled={!!busy} onClick={() => choose(file, true)} className="btn-ghost text-red-500" aria-label={`${bn ? 'মুছুন' : 'Delete'} ${file.name}`}><Trash2 size={16} /></button>
          </div>
        </div>)}
      </> : <>
        <p className="break-all font-semibold">{selection.file.name}</p>
        <p className="st-cloud-sub break-all">{bn ? 'ড্রাইভ ফাইল আইডি' : 'Drive file ID'}: {selection.file.id}</p>
        {selection.deletion ? <>
          <p>{bn ? 'ড্রাইভ থেকে শুধু এই কপিটি স্থায়ীভাবে মুছে যাবে। এটিই শেষ কপি হলে ড্রাইভে আর ব্যাকআপ থাকবে না। ডিভাইসের ডেটা বদলাবে না।' : 'Permanently delete only this copy from Drive? If it is the last copy, no Drive backup will remain. Data on this device will not change.'}</p>
          <button type="button" className="btn-primary w-full" disabled={!!busy} onClick={() => confirm()}>{bn ? 'এই কপি মুছে ফেলা নিশ্চিত করুন' : 'Confirm Deletion of This Copy'}</button>
        </> : review ? <RestoreReviewPanel review={review} busy={!!busy} onConfirm={confirm} onCancel={cancel} /> : <>
          <label className="block">{bn ? 'এই কপির পাসওয়ার্ড' : 'Password for this copy'}<input type="password" value={password} disabled={!!busy} onChange={e => setPassword(e.target.value)} className="input" autoComplete="off" /></label>
          <button type="button" disabled={!password || !!busy} onClick={preview} className="btn-primary w-full">{bn ? 'খুলে দেখুন (কিছু লেখা হবে না)' : 'Unlock Preview (No Changes)'}</button>
        </>}
        {!review && <button type="button" data-back-dismiss disabled={busy === 'applying'} onClick={cancel} className="btn-ghost w-full">{bn ? 'বাতিল' : 'Cancel'}</button>}
      </>}
    </div>
  </Modal>
}
