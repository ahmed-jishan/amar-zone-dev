'use client'

import { useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { Cloud, History, Loader2, LogOut, ShieldCheck, Upload } from 'lucide-react'
import { gdriveAuth } from '@/lib/sync/gdrive-auth'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import SyncDialog from '@/components/sync/SyncDialog'
import BackupListDialog from '@/components/sync/BackupListDialog'

export default function CloudSyncCard() {
  const settings = useSettingsStore()
  const bn = settings.language === 'bn'
  const [connected, setConnected] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [dialog, setDialog] = useState<'backup' | 'history' | 'file' | null>(null)
  const configured = gdriveAuth.isConfigured()
  const android = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'

  useEffect(() => {
    const refresh = () => setConnected(gdriveAuth.isConnected())
    refresh()
    window.addEventListener('focus', refresh)
    const timer = window.setInterval(refresh, 30000)
    return () => { window.removeEventListener('focus', refresh); window.clearInterval(timer) }
  }, [])

  const changeConnection = async () => {
    setBusy(true); setError('')
    try {
      if (connected) {
        try { await gdriveAuth.disconnect() } finally { settings.disconnectGDrive() }
      } else {
        settings.setGDriveConnected(await gdriveAuth.connect())
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update the Drive connection.')
    } finally { setConnected(gdriveAuth.isConnected()); setBusy(false) }
  }

  const close = () => { setDialog(null); setConnected(gdriveAuth.isConnected()) }
  const verifiedAt = settings.lastVerifiedBackupAt

  return (
    <div className="st-cloud-card overflow-hidden" style={{ margin: 16 }}>
      <div className="st-cloud-health-banner flex items-center gap-3 px-4 py-3">
        {verifiedAt ? <ShieldCheck size={21} /> : <Cloud size={21} />}
        <div>
          <div className="st-cloud-title">{bn ? 'গুগল ড্রাইভ ব্যাকআপ' : 'Google Drive Backups'}</div>
          <p className="st-cloud-sub" role="status">{verifiedAt
            ? `${bn ? 'এই ডিভাইসে সর্বশেষ যাচাই' : 'Last verified on this device'}: ${new Date(verifiedAt).toLocaleString()}`
            : (bn ? 'এই ডিভাইস থেকে এখনও ব্যাকআপ নেওয়া হয়নি' : 'Never backed up from this device')}</p>
        </div>
      </div>
      <div className="p-4 space-y-3">
        <p className="text-sm">{bn
          ? 'আপনি শুরু করলেই পাসওয়ার্ড দিয়ে এনক্রিপ্ট করে নতুন একটি ব্যাকআপ রাখা হয়। পুরোনো কপি বদলানো হয় না। স্বয়ংক্রিয় বা দুই দিকের সিঙ্ক নেই।'
          : 'Each manual backup saves a new encrypted copy. Earlier copies are not replaced. There is no automatic or two-way sync.'}</p>
        {connected && <><p className="st-cloud-sub">{bn ? 'সংযুক্ত' : 'Connected'}{settings.gdriveEmail && `: ${settings.gdriveEmail}`}</p><p className="st-cloud-sub">{bn ? 'সংযোগ বিচ্ছিন্ন করলে শুধু এই সেশন শেষ হয়। অনুমতি সরাতে গুগল অ্যাকাউন্ট সেটিংস ব্যবহার করুন।' : 'Disconnect ends this session. To revoke Google permissions, use your Google Account settings.'}</p></>}
        {!configured && <p className="st-cloud-sub">{android
          ? (bn ? 'সরাসরি Drive সংযোগের জন্য Google-এ নিবন্ধিত সাইনিংসহ APK প্রয়োজন। Android ফাইল পিকার দিয়ে এনক্রিপ্টেড কপি Drive-এ রাখা যায়।' : 'Direct Drive sign-in requires an APK signed with the certificate registered with Google. The Android file picker can save an encrypted copy to Drive.')
          : (bn ? 'এই সংস্করণে ড্রাইভ সংযোগ নেই। ফাইল ব্যাকআপ বা অফলাইন QR ব্যবহার করুন।' : 'Drive is not configured in this build. Use a local backup file or optical QR transfer.')}</p>}
        {configured && !connected && <p className="st-cloud-sub">{bn ? 'ড্রাইভ ব্যবহার করতে এই সেশনে সংযোগ করুন।' : 'Connect for this session to use Drive.'}</p>}
        {error && <p role="alert" className="st-cloud-error">{error}</p>}
        {connected && <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setDialog('backup')} className="mo-submit mo-submit--neu flex items-center justify-center gap-2"><Upload size={16} />{bn ? 'ব্যাকআপ নিন' : 'Create Backup'}</button>
          <button type="button" onClick={() => setDialog('history')} className="mo-submit mo-submit--cancel flex items-center justify-center gap-2"><History size={16} />{bn ? 'ব্যাকআপের তালিকা' : 'Backup History'}</button>
        </div>}
        {(configured || connected) && <button type="button" disabled={busy} onClick={changeConnection} className="mo-submit mo-submit--cancel flex items-center justify-center gap-2 w-full">
          {busy ? <Loader2 size={16} className="animate-spin" /> : connected ? <LogOut size={16} /> : <Cloud size={16} />}
          {connected ? (bn ? 'সংযোগ বিচ্ছিন্ন করুন' : 'Disconnect Drive') : (bn ? 'গুগল ড্রাইভ সংযোগ করুন' : 'Connect Google Drive')}
        </button>}
        {android && !connected && <button type="button" onClick={() => setDialog('file')} className="mo-submit mo-submit--neu flex items-center justify-center gap-2 w-full">
          <Upload size={16} />{bn ? 'Android দিয়ে ব্যাকআপ ফাইল সেভ করুন' : 'Save Backup via Android'}
        </button>}
      </div>
      {dialog === 'backup' && <SyncDialog open onClose={close} />}
      {dialog === 'file' && <SyncDialog open onClose={close} destination="file" />}
      {dialog === 'history' && <BackupListDialog open onClose={close} />}
    </div>
  )
}
