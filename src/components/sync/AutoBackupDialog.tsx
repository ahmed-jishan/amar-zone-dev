'use client'

import { useState } from 'react'
import { Loader2, ShieldCheck } from 'lucide-react'
import { Modal } from '@/components/shared/Modal'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { autoBackup } from '@/lib/sync/auto-backup'
import { backupProblem, useAutoBackup } from './useAutoBackup'

export default function AutoBackupDialog({ account, onClose }: { account: string; onClose: () => void }) {
  const bn = useSettingsStore(s => s.language === 'bn')
  const status = useAutoBackup()
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [visible, setVisible] = useState(false)
  const [step, setStep] = useState<'form' | 'working' | 'saved' | 'waiting'>('form')
  const [error, setError] = useState('')
  const ready = password.trim().length >= 8 && password === repeat

  const submit = async () => {
    if (!ready || step !== 'form') return
    setStep('working'); setError('')
    try {
      const saved = await autoBackup.turnOn(password, account)
      setPassword(''); setRepeat('')
      setStep(saved ? 'saved' : 'waiting')
    } catch {
      setError(bn ? 'চালু করা যায়নি। এই ফোনে চাবি সংরক্ষণ হয়নি। আবার চেষ্টা করুন।' : 'Could not turn this on. The key was not stored on this phone. Try again.')
      setStep('form')
    }
  }

  return <Modal open onClose={() => { if (step !== 'working') onClose() }} title={bn ? 'স্বয়ংক্রিয় ব্যাকআপ' : 'Automatic Backup'}>
    <div className="space-y-4 text-sm">
      {step === 'form' && <form className="space-y-4" onSubmit={event => { event.preventDefault(); void submit() }}>
        <p>{bn ? 'কিছু বদলালেই অ্যাপ নিজে থেকে তালা দেওয়া একটি নতুন কপি আপনার ড্রাইভে রাখবে।' : 'Whenever something changes, the app saves a new locked copy to your Drive by itself.'}</p>
        <p className="cloud-warning"><strong>{bn ? 'পাসওয়ার্ডটি লিখে রাখুন।' : 'Write this password down.'}</strong> {bn ? 'নতুন ফোনে তথ্য ফেরাতে এটি লাগবে। ভুলে গেলে আমরা বা গুগল কেউই কপি খুলতে পারব না।' : 'You need it to restore on a new phone. If you forget it, neither we nor Google can open the copy.'}</p>
        <label className="block">{bn ? 'ব্যাকআপের পাসওয়ার্ড (অন্তত ৮ অক্ষর)' : 'Backup password (at least 8 characters)'}<input type={visible ? 'text' : 'password'} className="input" autoComplete="new-password" autoCapitalize="none" value={password} onChange={e => setPassword(e.target.value)} /></label>
        <label className="block">{bn ? 'পাসওয়ার্ডটি আবার লিখুন' : 'Repeat backup password'}<input type={visible ? 'text' : 'password'} className="input" autoComplete="new-password" autoCapitalize="none" value={repeat} onChange={e => setRepeat(e.target.value)} /></label>
        <label className="flex items-center gap-2 min-h-[44px]"><input type="checkbox" checked={visible} onChange={e => setVisible(e.target.checked)} />{bn ? 'পাসওয়ার্ড দেখান' : 'Show password'}</label>
        {repeat && repeat !== password && <p role="status">{bn ? 'পাসওয়ার্ড মিলছে না।' : 'The passwords do not match.'}</p>}
        {error && <p role="alert" className="st-cloud-error">{error}</p>}
        <button type="submit" className="btn-primary w-full" disabled={!ready}>{bn ? 'চালু করে এখনই ব্যাকআপ নিন' : 'Turn On and Back Up Now'}</button>
      </form>}
      {step === 'working' && <p role="status" className="flex gap-2"><Loader2 size={17} className="animate-spin" />{bn ? 'কপি পাঠিয়ে ড্রাইভ থেকে মিলিয়ে দেখা হচ্ছে…' : 'Sending the copy and checking it against Drive...'}</p>}
      {(step === 'saved' || step === 'waiting') && <>
        <p role="status" className="flex gap-2">{step === 'saved' && <ShieldCheck size={18} aria-hidden="true" />}<span>{step === 'saved'
          ? (bn ? 'চালু হয়েছে। প্রথম কপিটি ড্রাইভ থেকে খুলে মিলিয়ে দেখা হয়েছে।' : 'On. The first copy was opened from Drive and matches this phone.')
          : `${bn ? 'চালু হয়েছে, তবে এখনও কোনো কপি রাখা হয়নি।' : 'On, but no copy has been saved yet.'} ${backupProblem(status, bn) || (bn ? 'প্রথম তথ্য যোগ করলেই ব্যাকআপ শুরু হবে।' : 'Backup starts after you add your first record.')}`}</span></p>
        <button type="button" className="btn-primary w-full" onClick={onClose}>{bn ? 'ঠিক আছে' : 'Done'}</button>
      </>}
    </div>
  </Modal>
}
