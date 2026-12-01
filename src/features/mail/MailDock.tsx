'use client'

import { useContext } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { Brush, Home, Inbox, SquarePen, UsersRound } from 'lucide-react'
import { MailDockHost } from '@/components/shared/TabsShell'

interface MailDockProps {
  bn: boolean
  active: 'mailbox' | 'cleanup' | 'jobs' | 'replies'
  connected: boolean
  onInbox: () => void
  onCompose: () => void
  onCleanup: () => void
  onAccounts: () => void
}

export default function MailDock({ bn, active, connected, onInbox, onCompose, onCleanup, onAccounts }: MailDockProps) {
  const host = useContext(MailDockHost)
  if (!host) return null

  const actions = [
    { id: 'mailbox', icon: Inbox, label: bn ? 'মেইলবক্স' : 'Mailbox', run: onInbox },
    { id: 'compose', icon: SquarePen, label: bn ? 'লিখুন' : 'Compose', run: onCompose },
    { id: 'cleanup', icon: Brush, label: bn ? 'পরিষ্কার' : 'Clean', run: onCleanup },
    { id: 'accounts', icon: UsersRound, label: bn ? 'অ্যাকাউন্ট' : 'Accounts', run: onAccounts },
  ]

  return createPortal(
    <div className="shell-destinations" role="group" lang={bn ? 'bn' : 'en'} aria-label={bn ? 'মেইলের কাজ' : 'Mail actions'}>
      <Link href="/home/" prefetch={false} scroll={false} className="shell-destination">
        <span className="shell-symbol"><Home size={20} aria-hidden="true" /></span><span>{bn ? 'হোম' : 'Home'}</span>
      </Link>
      {actions.map(({ id, icon: Icon, label, run }) => (
        <button key={id} type="button" className="shell-destination" data-center={id === 'compose' || undefined}
          aria-current={connected && id === active ? 'location' : undefined}
          aria-haspopup={id === 'compose' || id === 'accounts' ? 'dialog' : undefined}
          disabled={!connected && id !== 'accounts'} onClick={run}>
          <span className="shell-symbol"><Icon size={20} aria-hidden="true" /></span><span>{label}</span>
        </button>
      ))}
    </div>, host,
  )
}
