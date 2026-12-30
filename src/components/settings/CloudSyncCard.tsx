'use client'

import { useCallback, useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { AlertTriangle, Cloud, History, Loader2, LogOut, RefreshCw, ShieldCheck, Upload } from 'lucide-react'
import { collectBackupPayload, hasUserRecords } from '@/lib/backup'
import { gdriveAuth } from '@/lib/sync/gdrive-auth'
import { autoBackup } from '@/lib/sync/auto-backup'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { backupProblem, useAutoBackup } from '@/components/sync/useAutoBackup'
import AutoBackupDialog from '@/components/sync/AutoBackupDialog'
import SyncDialog from '@/components/sync/SyncDialog'
import BackupListDialog from '@/components/sync/BackupListDialog'

const same = (a?: string, b?: string) => !!a && a.toLowerCase() === b?.toLowerCase()

export default function CloudSyncCard() {
  const settings = useSettingsStore()
  const auto = useAutoBackup()
  const bn = settings.language === 'bn'
  const [connected, setConnected] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [found, setFound] = useState<string | null>(null)
  const [dialog, setDialog] = useState<'auto' | 'backup' | 'history' | 'file' | null>(null)
  const configured = gdriveAuth.isConfigured()
  const android = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'

  useEffect(() => {
    const refresh = () => setConnected(gdriveAuth.isConnected())
    refresh()
    window.addEventListener('focus', refresh)
    const timer = window.setInterval(refresh, 30000)
    return () => { window.removeEventListener('focus', refresh); window.clearInterval(timer) }
  }, [])

  // On a new or erased phone, look for earlier copies before anything else.
  const lookForCopies = useCallback(async () => {
    try {
      if (hasUserRecords(collectBackupPayload())) return
      const newest = (await gdriveAuth.listBackups()).find(file => file.modifiedTime)
      if (newest) setFound(newest.modifiedTime!)
    } catch { /* The history button reports its own errors. */ }
  }, [])

  // Android renews the chosen account without a screen, so the card does not ask to connect on every start.
  const remembered = settings.gdriveEmail
  useEffect(() => {
    if (!android || !configured || !remembered || connected) return
    let live = true
    gdriveAuth.resume(remembered).then(profile => {
      if (!live) return
      useSettingsStore.getState().setGDriveConnected(profile)
      setConnected(true)
    }, () => { /* The connect button stays available. */ })
    return () => { live = false }
  }, [android, configured, remembered, connected])

  const connect = async () => {
    setBusy(true); setError('')
    try {
      const profile = await gdriveAuth.connect()
      settings.setGDriveConnected(profile)
      setConnected(true)
      if (auto.enabled && same(auto.account, profile.email)) void autoBackup.run()
      else await lookForCopies()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update the Drive connection.')
    } finally { setConnected(gdriveAuth.isConnected()); setBusy(false) }
  }

  const disconnect = async () => {
    setBusy(true); setError(''); setFound(null)
    try {
      await autoBackup.turnOff()
      try { await gdriveAuth.disconnect() } finally { settings.disconnectGDrive() }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update the Drive connection.')
    } finally { setConnected(gdriveAuth.isConnected()); setBusy(false) }
  }

  const close = () => { setDialog(null); setConnected(gdriveAuth.isConnected()) }
  const otherAccount = auto.enabled && connected && !same(auto.account, settings.gdriveEmail)
  const verifiedAt = [auto.verifiedAt, settings.lastVerifiedBackupAt].filter((v): v is string => !!v).sort().at(-1)
  const when = (value: string) => new Date(value).toLocaleString(bn ? 'bn-BD' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
  const problem = auto.enabled ? backupProblem(auto, bn) : ''
  const headline = !auto.enabled ? (bn ? 'গুগল ড্রাইভ ব্যাকআপ' : 'Google Drive Backup')
    : auto.saving ? (bn ? 'ব্যাকআপ হচ্ছে…' : 'Backing up...')
      : problem ? (bn ? 'ব্যাকআপ হালনাগাদ নয়' : 'Backup is not up to date')
        : auto.unsavedSince ? (bn ? 'নতুন বদল পাঠানোর অপেক্ষায়' : 'New changes are waiting to be sent')
          : auto.verifiedAt ? (bn ? 'সব তথ্য ড্রাইভে আছে' : 'Everything is backed up') : (bn ? 'ব্যাকআপ চালু আছে' : 'Backup is on')
  const Mark = auto.saving ? Loader2 : problem ? AlertTriangle : auto.enabled && !auto.unsavedSince ? ShieldCheck : Cloud
  const primary = 'mo-submit mo-submit--neu flex items-center justify-center gap-2'
  const quiet = 'mo-submit mo-submit--cancel flex items-center justify-center gap-2'

  return (
    <div className="st-cloud-card overflow-hidden" style={{ margin: 16 }}>
      <div className="st-cloud-health-banner flex items-center gap-3 px-4 py-3">
        <Mark size={21} className={auto.saving ? 'animate-spin' : undefined} aria-hidden="true" />
        <div role="status">
          <div className="st-cloud-title">{headline}</div>
          <p className="st-cloud-sub">{verifiedAt
            ? `${bn ? 'ড্রাইভ থেকে শেষ যাচাই' : 'Last checked in Drive'}: ${when(verifiedAt)}`
            : (bn ? 'এই ডিভাইস থেকে এখনও ব্যাকআপ নেওয়া হয়নি' : 'Never backed up from this device')}</p>
        </div>
      </div>
      <div className="p-4 space-y-3">
        {problem && <p role="alert" className="cloud-warning">{problem}</p>}
        {found && <div className="cloud-warning space-y-2">
          <p>{bn ? `আপনার আগের ব্যাকআপ পাওয়া গেছে (${when(found)})।` : `Found your earlier backup (${when(found)}).`}</p>
          <button type="button" onClick={() => setDialog('history')} className={`${primary} w-full`}><History size={16} />{bn ? 'আগের তথ্য ফেরান' : 'Restore My Data'}</button>
        </div>}
        <p className="text-sm">{auto.enabled
          ? (bn ? 'কিছু বদলালে কয়েক সেকেন্ড পরে, আর অ্যাপ থেকে বের হলে, নতুন কপি যায়। একাধিক ফোনের তথ্য নিজে থেকে মেশানো হয় না; রিস্টোরের সময় আপনি দেখে ঠিক করেন।'
            : 'A new copy is sent shortly after a change and when you leave the app. Several phones are never mixed automatically; you review that when restoring.')
          : (bn ? 'ফোন হারালে বা অ্যাপ মুছে গেলেও যেন হিসাব ফিরে পান, সেজন্য স্বয়ংক্রিয় ব্যাকআপ চালু রাখুন।' : 'Turn on automatic backup so a lost phone or a removed app does not take your records with it.')}</p>
        {connected && settings.gdriveEmail && <p className="st-cloud-sub">{bn ? 'সংযুক্ত' : 'Connected'}: {settings.gdriveEmail}</p>}
        {!configured && <p className="st-cloud-sub">{android
          ? (bn ? 'সরাসরি Drive সংযোগের জন্য Google-এ নিবন্ধিত সাইনিংসহ APK প্রয়োজন। Android ফাইল পিকার দিয়ে এনক্রিপ্টেড কপি Drive-এ রাখা যায়।' : 'Direct Drive sign-in requires an APK signed with the certificate registered with Google. The Android file picker can save an encrypted copy to Drive.')
          : (bn ? 'এই সংস্করণে ড্রাইভ সংযোগ নেই। ফাইল ব্যাকআপ বা অফলাইন QR ব্যবহার করুন।' : 'Drive is not configured in this build. Use a local backup file or optical QR transfer.')}</p>}
        {configured && !connected && !android && <p className="st-cloud-sub">{bn ? 'ব্রাউজারে প্রতিবার খোলার পর সংযোগ করতে হয়। অ্যান্ড্রয়েড অ্যাপে একবারই যথেষ্ট।' : 'A browser asks you to connect each time. The Android app needs it once.'}</p>}
        {otherAccount && <p role="alert" className="cloud-warning">{bn ? `স্বয়ংক্রিয় ব্যাকআপ ${auto.account} অ্যাকাউন্টে যায়, কিন্তু এখন অন্য অ্যাকাউন্ট সংযুক্ত। এই অ্যাকাউন্টে নিতে চাইলে আবার চালু করুন।` : `Automatic backup belongs to ${auto.account}, but another account is connected. Turn it on again to use this one.`}</p>}
        {error && <p role="alert" className="st-cloud-error">{error}</p>}

        {connected && (!auto.enabled || otherAccount || auto.problem === 'password') && <button type="button" onClick={() => setDialog('auto')} className={`${primary} w-full`}><ShieldCheck size={16} />{bn ? 'স্বয়ংক্রিয় ব্যাকআপ চালু করুন' : 'Turn On Automatic Backup'}</button>}
        {connected && <div className="grid grid-cols-2 gap-2">
          {auto.enabled && !otherAccount
            ? <button type="button" disabled={auto.saving} onClick={() => void autoBackup.run()} className={primary}><RefreshCw size={16} />{bn ? 'এখনই ব্যাকআপ' : 'Back Up Now'}</button>
            : <button type="button" onClick={() => setDialog('backup')} className={quiet}><Upload size={16} />{bn ? 'একবার ব্যাকআপ নিন' : 'Create Backup'}</button>}
          <button type="button" onClick={() => setDialog('history')} className={quiet}><History size={16} />{bn ? 'কপি দেখুন ও ফেরান' : 'Copies and Restore'}</button>
        </div>}
        {configured && !connected && <button type="button" disabled={busy} onClick={connect} className={`${primary} w-full`}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Cloud size={16} />}{bn ? 'গুগল ড্রাইভ সংযোগ করুন' : 'Connect Google Drive'}
        </button>}
        {android && !connected && <button type="button" onClick={() => setDialog('file')} className={`${quiet} w-full`}>
          <Upload size={16} />{bn ? 'Android দিয়ে ব্যাকআপ ফাইল সেভ করুন' : 'Save Backup via Android'}
        </button>}
        <details className="st-cloud-sub">
          <summary>{bn ? 'কী কী কপিতে থাকে না' : 'What is not in the copy'}</summary>
          <p>{bn ? 'পুরোনো পাসওয়ার্ড নোট, অ্যাপের PIN, গুগল অ্যাকাউন্টের লগইন এবং মেইল ও চাকরির আবেদনের তালিকা। এগুলো এই ফোনেই থাকে। বাকি সব আছে: টাকা, কাজ, নোট ও ছবি, নামাজ, তাসবিহ, দোয়া, কুরআন, স্বাস্থ্য, যাকাত, বাজারের তালিকা, ক্যালকুলেটর ও পছন্দ।'
            : 'Old password notes, the app PIN, Google sign-ins, and the mail and job application lists stay on this phone. Everything else is included: money, tasks, notes and pictures, prayer, tasbih, dua, Quran, health, zakat, shopping list, calculator and preferences.'}</p>
          <p>{bn ? 'গুগলের অনুমতি পুরোপুরি সরাতে গুগল অ্যাকাউন্ট সেটিংস ব্যবহার করুন। সংযোগ বিচ্ছিন্ন করলে ড্রাইভের কপি থেকে যায়।' : 'To revoke Google permissions, use your Google Account settings. Disconnecting keeps the copies in Drive.'}</p>
        </details>
        {(connected || auto.enabled) && <button type="button" disabled={busy || auto.saving} onClick={disconnect} className={`${quiet} w-full`}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : <LogOut size={16} />}{auto.enabled ? (bn ? 'ব্যাকআপ বন্ধ করে বিচ্ছিন্ন করুন' : 'Turn Off and Disconnect') : (bn ? 'সংযোগ বিচ্ছিন্ন করুন' : 'Disconnect Drive')}
        </button>}
      </div>
      {dialog === 'auto' && settings.gdriveEmail && <AutoBackupDialog account={settings.gdriveEmail} onClose={close} />}
      {dialog === 'backup' && <SyncDialog open onClose={close} />}
      {dialog === 'file' && <SyncDialog open onClose={close} destination="file" />}
      {dialog === 'history' && <BackupListDialog open onClose={close} />}
    </div>
  )
}
