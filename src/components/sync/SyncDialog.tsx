'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Modal } from '@/components/shared/Modal'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { backUpCurrentAccount } from '@/lib/sync/sync-manager'

export default function SyncDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const bn = useSettingsStore(s => s.language === 'bn')
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [state, setState] = useState<'idle' | 'working' | 'done'>('idle')
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])

  const create = async () => {
    if (request.current || password.trim().length < 8 || password !== repeat) return
    const controller = new AbortController()
    request.current = controller
    setState('working'); setError(''); setPassword(''); setRepeat('')
    try {
      await backUpCurrentAccount(password, controller.signal)
      if (controller.signal.aborted) return
      setState('done')
    } catch (err) {
      if (!controller.signal.aborted) { setError(err instanceof Error ? err.message : 'Backup failed.'); setState('idle') }
    } finally { request.current = null }
  }

  return <Modal open={open} onClose={() => { if (state !== 'working') onClose() }} title={bn ? 'এনক্রিপ্টেড ব্যাকআপ' : 'Create Encrypted Backup'}>
    <div className="space-y-4 text-sm">
      {state === 'idle' && <>
        <p>{bn ? 'এটি নতুন একটি কপি। অ্যাপ পাসওয়ার্ড সংরক্ষণ করে না। এই কপি খুলতে পাসওয়ার্ডটি নিজের কাছে রাখুন।' : 'This creates a new copy. The app does not save the password. Keep it somewhere safe; it is needed to restore this copy.'}</p>
        <p className="st-cloud-sub">{bn ? 'কপিতে অর্থ, নোট, স্বাস্থ্য ও নামাজের সংরক্ষিত অবস্থানের মতো ব্যক্তিগত তথ্য থাকতে পারে। ডিভাইসের লক, অ্যাকাউন্টের পরিচয়পত্র ও পাসওয়ার্ড নোট বাদ যায়।' : 'This portable snapshot can include finances, notes, health records and your saved prayer location. Device locks, account credentials and password notes are excluded.'}</p>
        <label className="block">{bn ? 'ব্যাকআপের পাসওয়ার্ড (অন্তত ৮ অক্ষর)' : 'Backup password (at least 8 characters)'}<input type="password" className="input" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
        <label className="block">{bn ? 'পাসওয়ার্ডটি আবার লিখুন' : 'Repeat backup password'}<input type="password" className="input" autoComplete="new-password" value={repeat} onChange={e => setRepeat(e.target.value)} /></label>
        {repeat && repeat !== password && <p role="status">{bn ? 'পাসওয়ার্ড মিলছে না।' : 'The passwords do not match.'}</p>}
        {error && <p role="alert" className="st-cloud-error">{error}</p>}
        <button type="button" className="btn-primary w-full" disabled={password.trim().length < 8 || password !== repeat} onClick={create}>{bn ? 'নতুন ব্যাকআপ তৈরি করুন' : 'Create New Backup'}</button>
      </>}
      {state === 'working' && <p role="status" className="flex gap-2"><Loader2 size={17} className="animate-spin" />{bn ? 'এনক্রিপ্ট, আপলোড ও ড্রাইভ থেকে কপি যাচাই করা হচ্ছে…' : 'Encrypting, uploading and verifying the copy from Drive...'}</p>}
      {state === 'done' && <><p role="status">{bn ? 'নতুন কপিটি ড্রাইভ থেকে পড়ে ও ডিক্রিপ্ট করে যাচাই করা হয়েছে।' : 'The new copy was downloaded from Drive, decrypted and verified.'}</p><button type="button" className="btn-primary w-full" onClick={onClose}>{bn ? 'বন্ধ করুন' : 'Close'}</button></>}
    </div>
  </Modal>
}
