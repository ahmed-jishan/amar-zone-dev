'use client'

import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Download, Upload } from 'lucide-react'
import { Modal } from '@/components/shared/Modal'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { buildBackupEnvelope, collectBackupPayload, downloadBackupFile, getBackupCounts, guardRestorePreview, listSnapshots, parsePortableBackup, readBackupFile, restoreBackup, rollbackToSnapshot } from '@/lib/backup'
import { BACKUP_META_KEYS, type BackupCounts, type BackupEnvelope, type BackupModule, type ModuleSelection } from '@/lib/backup/types'

type Action = 'menu' | 'export' | 'import'
export default function BackupManagerDialog({ open, onClose, initialAction = 'menu' }: { open: boolean; onClose: () => void; initialAction?: Action }) {
  const bn = useSettingsStore(s => s.language === 'bn')
  const t = (en: string, bengali: string) => bn ? bengali : en
  const [step, setStep] = useState<Action | 'password' | 'preview' | 'saved' | 'restored'>(initialAction)
  const [env, setEnv] = useState<BackupEnvelope | null>(null)
  const [encrypted, setEncrypted] = useState<Record<string, unknown> | null>(null)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [journals, setJournals] = useState<ReturnType<typeof listSnapshots>>([])
  const guard = useRef<(() => void) | null>(null)
  const [localCounts, setLocalCounts] = useState<BackupCounts | null>(null)
  const operation = useRef<AbortController | null>(null)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    try { setJournals(listSnapshots()) } catch { setError('Local storage is unavailable.') }
    return () => operation.current?.abort()
  }, [])
  const close = () => {
    operation.current?.abort()
    if (step === 'restored') window.location.reload()
    else onClose()
  }
  const run = async (action: (current: () => boolean) => Promise<void>) => {
    operation.current?.abort()
    const controller = new AbortController()
    operation.current = controller
    const current = () => !controller.signal.aborted
    setError(''); setBusy(true)
    try { await action(current) }
    catch (e) { if (current()) setError(e instanceof Error ? e.message : t('Operation failed.', 'কাজটি ব্যর্থ হয়েছে।')) }
    finally { if (current()) setBusy(false) }
  }
  const selection = (backup: BackupEnvelope): ModuleSelection => Object.fromEntries(Object.keys(backup.data).map(name => [name, true]))
  const stage = (backup: BackupEnvelope) => {
    guard.current = guardRestorePreview(backup.data)
    setLocalCounts(getBackupCounts(collectBackupPayload(selection(backup))))
    setEnv(backup); setPassword(''); setEncrypted(null); setStep('preview')
  }
  const chooseFile = (file?: File) => file && run(async current => {
    const doc = JSON.parse(await readBackupFile(file))
    if (!current()) return
    if (doc?.schema === 'amar-zone.cloud-backup' || (doc?.v === 1 && doc?.alg === 'AES-GCM')) {
      setEncrypted(doc); setPassword(''); setStep('password'); return
    }
    const backup = await parsePortableBackup(doc)
    if (current()) stage(backup)
  })
  const decrypt = () => run(async current => {
    if (!encrypted) return
    const backup = encrypted.schema === 'amar-zone.cloud-backup'
      ? await (await import('@/lib/sync/sync-manager')).openCloudBackup(encrypted, password)
      : await import('@/lib/utils/encryptedBackup').then(m => m.decryptBackup(password, m.parseEncryptedBackup(JSON.stringify(encrypted))))
    if (current()) stage(backup)
  })
  const commit = (strategy: 'merge' | 'replace') => run(async current => {
    if (!env) return
    const result = await restoreBackup(env.data, { strategy, beforeCommit: () => {
      if (!current() || !guard.current) throw new Error(t('Restore canceled.', 'রিস্টোর বাতিল হয়েছে।'))
      guard.current()
    } })
    if (!current()) return
    if (!result.success) {
      if (result.snapshotKey) setJournals(listSnapshots())
      throw new Error(`${result.error ?? ''}${result.rolledBack ? t(' Original values were restored and verified.', ' আগের ডেটা ফিরিয়ে যাচাই করা হয়েছে।') : ''}`)
    }
    try { localStorage.setItem(BACKUP_META_KEYS.lastFileCheck, new Date().toISOString()) } catch { /* A missing history marker does not invalidate the verified restore. */ }
    setStep('restored')
    window.location.reload()
  })
  const moduleLabels: Record<BackupModule, string> = {
    tasks: t('Tasks', 'কাজ'), money: t('Money', 'মানি'), namaz: t('Prayer records', 'নামাজ লগ'),
    settings: t('App preferences', 'অ্যাপের পছন্দ'), prefs: t('Prayer preferences and location', 'নামাজের পছন্দ ও অবস্থান'),
    notes: t('Non-password notes', 'পাসওয়ার্ড ছাড়া নোট'), health: t('BMI history', 'বিএমআই ইতিহাস'),
    namazExtras: t('Tasbih, Dua and Quran data', 'তাসবিহ, দোয়া ও কুরআনের ডেটা'), zakat: t('Zakat inputs', 'যাকাতের তথ্য'),
    market: t('Shopping list', 'বাজারের তালিকা'), calculator: t('Calculator history', 'ক্যালকুলেটরের ইতিহাস'),
  }
  const counts = env ? getBackupCounts(env.data) : undefined
  const back = () => { guard.current = null; setStep('menu'); setEnv(null); setEncrypted(null); setPassword(''); setError('') }
  const countRows: [keyof BackupCounts, string, boolean][] = env ? [
    ['tasks', t('Tasks', 'কাজ'), !!env.data.tasks?.tasks], ['transactions', t('Transactions', 'লেনদেন'), !!env.data.money?.transactions],
    ['wallets', t('Wallets', 'ওয়ালেট'), !!env.data.money?.wallets], ['loans', t('Loans', 'ঋণ'), !!env.data.money?.loans],
    ['budgets', t('Budgets', 'বাজেট'), !!env.data.money?.budgets], ['savingsGoals', t('Savings goals', 'সঞ্চয়ের লক্ষ্য'), !!env.data.money?.savingsGoals],
    ['subscriptions', t('Subscriptions', 'সাবস্ক্রিপশন'), !!env.data.money?.subscriptions], ['assets', t('Assets', 'সম্পদ'), !!env.data.money?.assets],
    ['namazRecords', t('Prayer marks', 'নামাজ লগ'), !!(env.data.namaz?.logs || env.data.namaz?.records)],
    ['tasbih', t('Tasbih counters', 'তাসবিহ কাউন্টার'), !!env.data.namazExtras?.tasbihData], ['notes', t('Notes', 'নোট'), !!env.data.notes],
    ['bmiRecords', t('BMI records', 'বিএমআই রেকর্ড'), !!env.data.health],
  ] : []
  const actionClass = 'mo-submit mo-submit--neu flex items-center justify-center gap-2'
  return <Modal open={open} onClose={close} title={t('File Backup', 'ফাইল ব্যাকআপ')}>
    <div className="space-y-4 text-sm text-[var(--st-text-2)]">
      {error && <p role="alert" className="rounded-xl p-3 bg-[var(--st-danger-bg)] text-[var(--st-danger)]"><AlertTriangle className="inline mr-2" size={14} />{error}</p>}
      {journals.length > 0 ? <>
        <p>{t('An unfinished restore has a local recovery copy. Recover the previous values before continuing.', 'অসম্পূর্ণ রিস্টোরের একটি স্থানীয় কপি আছে। চালিয়ে যাওয়ার আগে আগের ডেটা ফেরান।')}</p>
        <button className={actionClass} onClick={() => { if (rollbackToSnapshot(journals[0].key)) window.location.reload(); else setError(t('Recovery could not be verified. The recovery copy was retained.', 'আগের ডেটা যাচাই করা যায়নি। কপিটি রাখা হয়েছে।')) }}>{t('Recover previous data', 'আগের ডেটা ফেরান')}</button>
      </> : <>
        {step === 'menu' && <>
          <button className={actionClass} onClick={() => setStep('export')}><Download size={16} />{t('Create a file backup', 'ফাইল ব্যাকআপ নিন')}</button>
          <button className={actionClass} onClick={() => setStep('import')}><Upload size={16} />{t('Preview a backup file', 'ব্যাকআপ ফাইল দেখুন')}</button>
        </>}
        {step === 'export' && <>
          <p>{t('The JSON file is not encrypted. It may include finances, prayer location, notes and health history. Keep it private. Password notes, device locks and Google credentials are excluded.', 'JSON ফাইলটি এনক্রিপ্ট করা নয়। এতে আর্থিক তথ্য, নামাজের অবস্থান, নোট ও স্বাস্থ্য ইতিহাস থাকতে পারে। ফাইলটি গোপন রাখুন। পাসওয়ার্ড নোট, ডিভাইস লক ও গুগল পরিচয়পত্র বাদ থাকে।')}</p>
          <button disabled={busy} className={actionClass} onClick={() => run(async current => { const backup = await buildBackupEnvelope(); if (!current()) return; await downloadBackupFile(backup); if (current()) setStep('saved') })}><Download size={16} />{t('Export portable data', 'বহনযোগ্য ডেটা এক্সপোর্ট করুন')}</button>
        </>}
        {step === 'saved' && <p role="status">{t('File sent to the download handler. Check your saved file using Preview.', 'ফাইলটি ডাউনলোডের জন্য পাঠানো হয়েছে। প্রিভিউ দিয়ে সংরক্ষিত ফাইলটি পরীক্ষা করুন।')}</p>}
        {step === 'import' && <>
          <p>{t('Select a SelfSync JSON file. Nothing is written until you review it and choose a restore action.', 'SelfSync JSON ফাইল নির্বাচন করুন। প্রিভিউ দেখে রিস্টোর না করা পর্যন্ত কিছুই লেখা হবে না।')}</p>
          <input type="file" accept=".json,application/json" hidden ref={input} onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; void chooseFile(file) }} />
          <button className={actionClass} disabled={busy} onClick={() => input.current?.click()}><Upload size={16} />{t('Choose file', 'ফাইল নির্বাচন করুন')}</button>
        </>}
        {step === 'password' && <>
          <label className="block">{t('Backup password', 'ব্যাকআপ পাসওয়ার্ড')}<input type="password" autoComplete="off" className="mo-inp" value={password} onChange={e => setPassword(e.target.value)} /></label>
          <button className={actionClass} onClick={decrypt} disabled={!password || busy}>{t('Decrypt and preview', 'ডিক্রিপ্ট করে প্রিভিউ দেখুন')}</button>
        </>}
        {step === 'preview' && env && counts && <>
          <p>{t('Created', 'তৈরির তারিখ')}: {new Date(env.createdAt).toLocaleString()}</p>
          <div className="rounded-xl border border-[var(--st-border)] p-3 space-y-2">
            <strong>{t('Included in this file', 'এই ফাইলে আছে')}</strong>
            {Object.entries(env.data).map(([k, section]) => <div key={k}><span>{moduleLabels[k as BackupModule]}</span><div className="text-xs text-[var(--st-text-3)]">{Object.keys(section).join(', ')}</div></div>)}
            {localCounts && countRows.some(([, , present]) => present) && <table className="w-full text-xs">
              <thead><tr><th scope="col" className="text-left">{t('Records', 'রেকর্ড')}</th><th scope="col">{t('File', 'ফাইল')}</th><th scope="col">{t('On device', 'এই ডিভাইস')}</th></tr></thead>
              <tbody>{countRows.filter(([, , present]) => present).map(([key, label]) => <tr key={key} className="border-t border-[var(--st-border)]"><th scope="row" className="py-1 text-left font-normal">{label}</th><td className="text-center">{counts[key]}</td><td className="text-center">{localCounts[key]}</td></tr>)}</tbody>
            </table>}
          </div>
          {env.data.namaz?.records && !env.data.namaz.logs && <p>{t('This file contains legacy prayer records, not live prayer marks. Live marks on this device are unchanged.', 'ফাইলটিতে পুরনো নামাজ রেকর্ড আছে, বর্তমান লগ নেই। এই ডিভাইসের বর্তমান লগ অপরিবর্তিত থাকবে।')}</p>}
          <p>{t('Merge keeps local-only records. Replace overwrites only the listed fields, including explicitly empty lists. Password notes and device security stay on this device. The app reloads after a verified restore.', 'মার্জ স্থানীয় রেকর্ডও রাখে। রিপ্লেস শুধু তালিকাভুক্ত অংশ বদলায়, খালি তালিকাও প্রযোজ্য। পাসওয়ার্ড নোট ও ডিভাইস সুরক্ষা অপরিবর্তিত থাকে। রিস্টোর যাচাই হলে অ্যাপ রিলোড হবে।')}</p>
          <button disabled={busy} className={actionClass} onClick={() => commit('merge')}>{t('Merge with this device', 'এই ডিভাইসের সাথে মার্জ করুন')}</button>
          <button disabled={busy} className="mo-submit mo-submit--exp" onClick={() => commit('replace')}>{t('Confirm replacement of included data', 'অন্তর্ভুক্ত ডেটা প্রতিস্থাপন নিশ্চিত করুন')}</button>
        </>}
        {step === 'restored' && <><p role="status">{t('Restore verified. Reload to use the restored data.', 'রিস্টোর যাচাই করা হয়েছে। নতুন ডেটা দেখতে রিলোড করুন।')}</p><button className={actionClass} onClick={close}>{t('Reload', 'রিলোড করুন')}</button></>}
        {busy && <p role="status">{t('Working…', 'কাজ চলছে…')}</p>}
        {step !== 'menu' && step !== 'restored' && <button disabled={busy} className="mo-submit mo-submit--cancel" onClick={back}>{t('Back', 'ফিরুন')}</button>}
      </>}
    </div>
  </Modal>
}
