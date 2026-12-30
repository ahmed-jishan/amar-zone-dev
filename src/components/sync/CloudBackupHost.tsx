'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { CloudOff } from 'lucide-react'
import { autoBackup } from '@/lib/sync/auto-backup'
import { backupProblem, useAutoBackup } from './useAutoBackup'

const DAY = 24 * 60 * 60 * 1000

/** Keeps the backup running on every page, and speaks up only when records have been unprotected for a day. */
export default function CloudBackupHost({ bn }: { bn: boolean }) {
  const status = useAutoBackup()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    autoBackup.start()
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => { window.clearInterval(timer); autoBackup.stop() }
  }, [])
  const waiting = status.unsavedSince ? now - Date.parse(status.unsavedSince) : 0
  if (!status.enabled || status.saving || !status.problem || waiting < DAY) return null
  const days = Math.floor(waiting / DAY)
  return <p role="status" className="cloud-stale">
    <CloudOff size={18} aria-hidden="true" />
    <span>{bn ? `${days.toLocaleString('bn-BD')} দিনের নতুন তথ্য ড্রাইভে যায়নি। ` : `Changes from the last ${days === 1 ? 'day' : `${days} days`} are not in Drive. `}{backupProblem(status, bn)}</span>
    <Link href="/settings/?section=cloud" prefetch={false}>{bn ? 'ঠিক করুন' : 'Fix'}</Link>
  </p>
}
