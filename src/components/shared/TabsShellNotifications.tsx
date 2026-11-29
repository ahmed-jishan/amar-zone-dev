'use client'

import { Bell } from 'lucide-react'
import NotificationCenter from '@/components/ui/NotificationCenter'

export default function TabsShellNotifications({ bn }: { bn: boolean }) {
  return (
    <>
      <button type="button" className="shell-tool" aria-haspopup="dialog" aria-label={bn ? 'বিজ্ঞপ্তি' : 'Notifications'} onClick={() => window.dispatchEvent(new Event('selfsync-open-notifications'))}>
        <Bell size={20} aria-hidden="true" />
      </button>
      <NotificationCenter />
    </>
  )
}
