'use client'

import { createContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { usePathname, useRouter } from 'next/navigation'
import { Capacitor } from '@capacitor/core'
import { Bell, CalendarDays, CheckSquare, Mail, Moon, Search, Settings, Wallet } from 'lucide-react'
import AppLockGate from '@/components/security/AppLockGate'
import DurableStorageNotice from '@/lib/store/DurableStorageNotice'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { useTheme } from '@/lib/hooks/useTheme'
import SafeRender from './SafeRender'
import './TabsShell.css'

const SearchPanel = dynamic(() => import('./TabsShellSearch'), { ssr: false })
const CaptureInbox = dynamic(() => import('@/features/capture/CaptureInbox'), { ssr: false })
const CalculatorModal = dynamic(() => import('@/components/ui/CalculatorModal'), { ssr: false })
const PrayerReminderSync = dynamic(() => import('@/features/namaz/components/PrayerReminderSync'), { ssr: false })
const Notifications = dynamic(() => import('./TabsShellNotifications'), {
  ssr: false,
  loading: () => <span className="shell-tool" aria-hidden="true"><Bell size={20} /></span>,
})

const destinations = [
  { path: '/tasks', icon: CheckSquare, en: 'Tasks', bn: 'কাজ' },
  { path: '/namaz', icon: Moon, en: 'Prayer', bn: 'নামাজ' },
  { path: '/home', icon: CalendarDays, en: 'Today', bn: 'আজ' },
  { path: '/money', icon: Wallet, en: 'Money', bn: 'টাকা' },
  { path: '/settings', icon: Settings, en: 'Settings', bn: 'সেটিংস' },
]

export const MailDockHost = createContext<HTMLDivElement | null>(null)

function StartupSkeleton() {
  return (
    <main className="shell-startup" aria-busy="true" aria-label="SelfSync">
      <strong lang="en">SelfSync</strong>
      <div className="shell-skeleton-lines" aria-hidden="true"><i /><i /><i /></div>
    </main>
  )
}

function dismissTopDialog() {
  const dialogs = Array.from(document.querySelectorAll<HTMLElement>('dialog[open], [role="dialog"], [aria-modal="true"], [data-modal-open="true"]'))
    .filter((el) => el.getClientRects().length > 0)
  // The active native dialog can precede another open dialog in document order.
  const focused = document.activeElement?.closest<HTMLElement>('dialog[open]')
  const modal = focused && dialogs.includes(focused) ? focused : dialogs.filter((el) => el.tagName === 'DIALOG').at(-1) ?? dialogs.at(-1)
  if (!modal) return false
  const dismiss = modal.querySelector<HTMLElement>('[data-back-dismiss], button[aria-label="Close" i], button[aria-label^="Close " i]')
  if (dismiss) dismiss.click()
  else if (modal instanceof HTMLDialogElement) {
    if (modal.dispatchEvent(new Event('cancel', { cancelable: true }))) modal.close()
  }
  else modal.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  return true
}

function PrivateShell({ children }: { children: React.ReactNode }) {
  const route = usePathname()?.replace(/\/$/, '') || '/home'
  const router = useRouter()
  const bn = useSettingsStore((s) => s.language === 'bn')
  const calculatorEnabled = useSettingsStore((s) => s.calculatorEnabled)
  const [searchOpen, setSearchOpen] = useState(false)
  const [mailHost, setMailHost] = useState<HTMLDivElement | null>(null)
  const isMail = route === '/mail'
  const main = useRef<HTMLElement>(null)
  const positions = useRef(new Map<string, number>())
  const searchButton = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    if (main.current) main.current.scrollTop = positions.current.get(route) ?? 0
  }, [route])

  useEffect(() => {
    const sync = () => setSearchOpen(location.hash === '#app-search' && history.state?.selfsyncSearch === true)
    sync()
    window.addEventListener('popstate', sync)
    return () => window.removeEventListener('popstate', sync)
  }, [route])

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    let disposed = false
    let remove: (() => Promise<void>) | undefined
    void import('@capacitor/app').then(async ({ App }) => {
      if (disposed) return
      const listener = await App.addListener('backButton', ({ canGoBack }) => {
        if (disposed || dismissTopDialog()) return
        if (!window.dispatchEvent(new Event('selfsync:back', { cancelable: true }))) return
        if (canGoBack) router.back()
        else if (route !== '/home' || location.search) router.replace('/home/')
        else void App.exitApp()
      })
      if (disposed) void listener.remove()
      else remove = () => listener.remove()
    }).catch(() => { /* The browser retains its normal history behavior. */ })
    return () => { disposed = true; void remove?.() }
  }, [route, router])

  const closeSearch = () => {
    setSearchOpen(false)
    if (history.state?.selfsyncSearch === true && location.hash === '#app-search') history.back()
    searchButton.current?.focus({ preventScroll: true })
  }

  const openSearch = () => {
    if (location.hash !== '#app-search' || !history.state?.selfsyncSearch) history.pushState({ selfsyncSearch: true }, '', '#app-search')
    setSearchOpen(true)
  }

  return (
    <div className="app-shell">
      <header className="shell-bar">
        <Link className="shell-brand" href="/home/" prefetch={false} lang="en">SelfSync</Link>
        <div className="shell-tools">
          <Link className="shell-mail-link" href="/mail/" prefetch={false} scroll={false} aria-current={isMail ? 'page' : undefined}>
            <Mail size={18} aria-hidden="true" /><span>{bn ? 'মেইল' : 'Mail'}</span>
          </Link>
          <button ref={searchButton} className="shell-tool" type="button" aria-haspopup="dialog" aria-label={bn ? 'অ্যাপে খুঁজুন' : 'Search the app'} onClick={openSearch}>
            <Search size={20} aria-hidden="true" />
          </button>
          <SafeRender name="Notifications"><Notifications bn={bn} /></SafeRender>
        </div>
      </header>
      <main className="shell-content" ref={main} onScroll={(e) => positions.current.set(route, e.currentTarget.scrollTop)}>
        <DurableStorageNotice />
        <MailDockHost.Provider value={isMail ? mailHost : null}>{children}</MailDockHost.Provider>
      </main>
      <nav className="shell-nav" aria-label={bn ? 'প্রধান নেভিগেশন' : 'Main navigation'}>
        <div className="bottom-nav">
          <div className="shell-dock">
            {isMail && <div className="shell-mail-host" ref={setMailHost} />}
            <div className="shell-destinations">
              {destinations.map(({ path, icon: Icon, en, bn: label }) => (
                <Link key={path} href={`${path}/`} prefetch={false} scroll={false} className="shell-destination" data-center={path === '/home' || undefined} aria-current={route === path ? 'page' : undefined}
                  onFocus={() => { if (route !== path) router.prefetch(`${path}/`) }} onPointerDown={() => { if (route !== path) router.prefetch(`${path}/`) }}>
                  <span className="shell-symbol"><Icon size={20} aria-hidden="true" /></span><span>{bn ? label : en}</span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </nav>
      {searchOpen && <SearchPanel bn={bn} onClose={closeSearch} onNavigate={() => setSearchOpen(false)} />}
      {route === '/money' && calculatorEnabled && <SafeRender name="Calculator"><CalculatorModal /></SafeRender>}
      {Capacitor.getPlatform() === 'android' && <SafeRender name="Quick capture"><CaptureInbox /></SafeRender>}
      <SafeRender name="Prayer reminders"><PrayerReminderSync /></SafeRender>
    </div>
  )
}

export default function TabsShell({ children }: { children: React.ReactNode }) {
  useTheme()
  return <AppLockGate fallback={<StartupSkeleton />}><PrivateShell>{children}</PrivateShell></AppLockGate>
}
