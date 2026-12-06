'use client'

import { useId, useState } from 'react'
import { Bell } from 'lucide-react'
import NotificationCenter from '@/components/ui/NotificationCenter'

export default function TabsShellNotifications({ bn }: { bn: boolean }) {
  const [{ open, hasReminders }, setHeaderState] = useState({ open: false, hasReminders: false })
  const status = useId()
  return (
    <>
      <button type="button" className="shell-tool shell-bell" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? 'shell-notification-center' : undefined}
        aria-label={bn ? 'বিজ্ঞপ্তি' : 'Notifications'} aria-describedby={hasReminders ? status : undefined} onClick={() => window.dispatchEvent(new Event('selfsync-open-notifications'))}>
        <Bell size={19} aria-hidden="true" />
        {hasReminders && <span className="shell-alert-dot" aria-hidden="true" />}
      </button>
      {hasReminders && <span className="sr-only" id={status}>{bn ? 'দেখার মতো ইন-অ্যাপ রিমাইন্ডার আছে' : 'There are in-app reminders to view'}</span>}
      <NotificationCenter onHeaderState={setHeaderState} />
    </>
  )
}
