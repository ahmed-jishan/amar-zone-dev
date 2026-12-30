'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Bell, Check, ChevronRight, CloudDownload, Languages, MapPin, X } from 'lucide-react'
import { useTaskStore } from '@/lib/store/taskStore'
import { useMoneyStore } from '@/features/money/store/moneyStore'
import { usePrefsStore } from '@/features/namaz/store/prefsStore'
import { getNotificationPermission } from '@/lib/native/notifications'
import { useSettingsStore } from '@/features/settings/store/settingsStore'

export const SETUP_KEY = 'selfsync-setup-dismissed'
const dismissedBefore = () => {
  try { return localStorage.getItem(SETUP_KEY) === '1' } catch { return true }
}

/** Only a profile without any tasks or ledger rows is new. Existing users never see this. */
export default function SetupCard({ bn }: { bn: boolean }) {
  const [hidden, setHidden] = useState(dismissedBefore)
  const fresh = useTaskStore(s => s.tasks.length === 0)
  const unused = useMoneyStore(s => s.transactions.length === 0)
  const located = usePrefsStore(s => s.location.source !== 'fallback')
  const wanted = useSettingsStore(s => s.notificationsEnabled)
  const [allowed, setAllowed] = useState(false)
  useEffect(() => {
    let live = true
    // The in-app switch alone does not mean the device will show anything.
    void getNotificationPermission().then(value => { if (live) setAllowed(value === 'granted') }, () => {})
    return () => { live = false }
  }, [])
  const alerts = wanted && allowed
  if (hidden || !fresh || !unused || (located && alerts)) return null

  const steps = [
    { href: '/settings/?section=cloud', icon: CloudDownload, done: false, title: bn ? 'আগের তথ্য ফেরান' : 'Restore earlier data', sub: bn ? 'ড্রাইভে ব্যাকআপ থাকলে' : 'If you have a Drive backup' },
    { href: '/settings/', icon: Languages, done: false, title: bn ? 'ভাষা ও মুদ্রা' : 'Language and currency', sub: bn ? 'বাংলা · বদলাতে চাপুন' : 'English · tap to change' },
    { href: '/namaz/?panel=preferences', icon: MapPin, done: located, title: bn ? 'নামাজের লোকেশন' : 'Prayer location', sub: bn ? 'সঠিক ওয়াক্তের জন্য দরকার' : 'Needed for accurate times' },
    { href: '/settings/', icon: Bell, done: alerts, title: bn ? 'নোটিফিকেশন' : 'Notifications', sub: bn ? 'কাজ, বিল ও নামাজ মনে করাবে' : 'For tasks, bills and prayer' },
  ]
  return <section className="setup-card" aria-labelledby="setup-title">
    <div className="setup-head">
      <h2 id="setup-title">{bn ? 'শুরু করার আগে' : 'Set up SelfSync'}</h2>
      <button type="button" aria-label={bn ? 'সেটআপ কার্ড লুকান' : 'Hide setup card'} onClick={() => {
        try { localStorage.setItem(SETUP_KEY, '1') } catch { /* Hidden for this visit only. */ }
        setHidden(true)
      }}><X size={18} aria-hidden="true" /></button>
    </div>
    <ul>
      {steps.map(({ href, icon: Icon, done, title, sub }) => <li key={title}>
        <Link href={href} prefetch={false} data-done={done || undefined}>
          <span className="setup-mark" aria-hidden="true">{done ? <Check size={18} /> : <Icon size={18} />}</span>
          <span><strong>{title}</strong><small>{done ? (bn ? 'হয়ে গেছে' : 'Done') : sub}</small></span>
          <ChevronRight size={17} aria-hidden="true" />
        </Link>
      </li>)}
    </ul>
  </section>
}
