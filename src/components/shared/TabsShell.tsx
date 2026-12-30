'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { usePathname, useRouter } from 'next/navigation'
import { Capacitor } from '@capacitor/core'
import { Bell, CalendarDays, CheckSquare, ChevronDown, Mail, Moon, Search, Settings, Wallet } from 'lucide-react'
import AppLockGate from '@/components/security/AppLockGate'
import DurableStorageNotice from '@/lib/store/DurableStorageNotice'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { useTheme } from '@/lib/hooks/useTheme'
import { triggerHaptic } from '@/lib/native/haptics'
import SafeRender from './SafeRender'
import './TabsShell.css'

const SearchPanel = dynamic(() => import('./TabsShellSearch'), { ssr: false })
const CaptureInbox = dynamic(() => import('@/features/capture/CaptureInbox'), { ssr: false })
const CalculatorModal = dynamic(() => import('@/components/ui/CalculatorModal'), { ssr: false })
const CloudBackupHost = dynamic(() => import('@/components/sync/CloudBackupHost'), { ssr: false })
const PrayerReminderSync = dynamic(() => import('@/features/namaz/components/PrayerReminderSync'), { ssr: false })
const Notifications = dynamic(() => import('./TabsShellNotifications'), {
  ssr: false,
  loading: () => <span className="shell-tool shell-bell" aria-hidden="true"><Bell size={19} /></span>,
})

const destinations = [
  { path: '/tasks', icon: CheckSquare, en: 'Tasks', bn: 'কাজ' },
  { path: '/namaz', icon: Moon, en: 'Prayer', bn: 'নামাজ' },
  { path: '/home', icon: CalendarDays, en: 'Today', bn: 'আজ' },
  { path: '/money', icon: Wallet, en: 'Money', bn: 'টাকা' },
  { path: '/settings', icon: Settings, en: 'Settings', bn: 'সেটিংস' },
]

function SyncMark() {
  return <svg viewBox="0 0 32 32" width="25" height="25" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M7.2 14.8c2.2-3.9 5-5.9 8.4-5.9 3 0 5.2 1.3 7 3.5m-.2-3.5.5 4.8-4.7-.4" />
    <path d="M24.8 17.2c-2.2 3.9-5 5.9-8.4 5.9-3 0-5.2-1.3-7-3.5m.2 3.5-.5-4.8 4.7.4" />
  </svg>
}

function StartupIntro({ failed = false }: { failed?: boolean }) {
  const bn = failed && typeof document !== 'undefined' && document.documentElement.lang.startsWith('bn')
  return (
    <main className="shell-startup" aria-busy={failed ? undefined : true} aria-label="SelfSync">
      <div className="shell-startup-content">
        <span className="shell-startup-mark" aria-hidden="true"><SyncMark /></span>
        <strong lang="en">SelfSync</strong>
        {failed ? <>
          <p role="alert">{bn ? 'অ্যাপ খুলতে সমস্যা হয়েছে। আবার চেষ্টা করলে সংরক্ষিত তথ্য রিসেট হবে না।' : 'SelfSync could not open. Retrying will not reset your stored data.'}</p>
          <button type="button" onClick={() => window.location.reload()}>{bn ? 'আবার চেষ্টা করুন' : 'Retry'}</button>
        </> : <p className="sr-only" role="status" lang="en">Starting SelfSync</p>}
      </div>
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
  const [headerPreference, setHeaderPreference] = useState<boolean | null>(null)
  // Loaded only after someone turned automatic backup on; Settings starts it the first time.
  const [cloudBackup, setCloudBackup] = useState(false)
  useEffect(() => { try { setCloudBackup(localStorage.getItem('selfsync-cloud-backup-v1') !== null) } catch { /* Storage errors have their own notice. */ } }, [route])
  const android = Capacitor.getPlatform() === 'android'
  const headerOpen = headerPreference ?? true
  const isMail = route === '/mail'
  const shell = useRef<HTMLDivElement>(null)
  const header = useRef<HTMLElement>(null)
  const main = useRef<HTMLElement>(null)
  const positions = useRef(new Map<string, number>())
  const shownRoute = useRef(route)
  const searchButton = useRef<HTMLButtonElement>(null)
  const headerToggle = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    const root = shell.current
    const bar = header.current
    if (!root || !bar || !headerOpen) return
    const measure = () => root.style.setProperty('--shell-expanded-height', `${Math.ceil(bar.getBoundingClientRect().height)}px`)
    measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(bar, { box: 'border-box' })
    return () => observer.disconnect()
  }, [headerOpen])

  useLayoutEffect(() => {
    if (!main.current) return
    main.current.scrollTop = positions.current.get(route) ?? 0
    shell.current?.toggleAttribute('data-scrolled', main.current.scrollTop > 8)
    if (shownRoute.current === route) return
    shownRoute.current = route
    // Opacity only: a transform here would re-anchor fixed descendants.
    if (window.matchMedia('(prefers-reduced-motion: no-preference)').matches) main.current.animate?.([{ opacity: .4 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' })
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
    const focusTarget = headerOpen ? searchButton.current : headerToggle.current
    focusTarget?.focus({ preventScroll: true })
  }

  const openSearch = () => {
    if (location.hash !== '#app-search' || !history.state?.selfsyncSearch) history.pushState({ selfsyncSearch: true }, '', '#app-search')
    setSearchOpen(true)
  }

  return (
    <div className="app-shell" data-android={android || undefined} data-header={headerOpen ? 'expanded' : 'collapsed'} ref={shell}>
      <header className="shell-bar" ref={header}>
        <button ref={headerToggle} type="button" className="shell-header-toggle" aria-controls="selfsync-masthead" aria-expanded={headerOpen}
          aria-label={headerOpen ? (bn ? 'হেডার লুকান' : 'Hide header') : (bn ? 'হেডার দেখান' : 'Show header')} onClick={() => setHeaderPreference(!headerOpen)}>
          <ChevronDown size={17} aria-hidden="true" />
        </button>
        <div id="selfsync-masthead" className="shell-masthead" hidden={!headerOpen}>
          <Link className="shell-brand" href="/home/" prefetch={false} aria-label="SelfSync">
            <span className="shell-brand-mark" aria-hidden="true">
              <SyncMark />
            </span>
            <span className="shell-brand-name" lang="en">SelfSync</span>
          </Link>
          <div className="shell-tools">
            <Link className="shell-mail-link" href="/mail/" prefetch={false} scroll={false} aria-label={bn ? 'মেইল' : 'Mail'} aria-current={isMail ? 'page' : undefined}>
              <span className="shell-mail-mark" aria-hidden="true"><Mail size={17} /></span><span className="shell-mail-copy">{bn ? 'মেইল' : 'Mail'}</span>
            </Link>
            <div className="shell-utilities">
              <button ref={searchButton} className="shell-tool" type="button" aria-haspopup="dialog" aria-expanded={searchOpen} aria-controls={searchOpen ? 'shell-app-search' : undefined} aria-label={bn ? 'অ্যাপে খুঁজুন' : 'Search the app'} onClick={openSearch}>
                <Search size={19} aria-hidden="true" />
              </button>
              <SafeRender name="Notifications"><Notifications bn={bn} /></SafeRender>
            </div>
          </div>
        </div>
      </header>
      <main className="shell-content" ref={main} onScroll={(e) => {
        const top = e.currentTarget.scrollTop
        positions.current.set(route, top)
        shell.current?.toggleAttribute('data-scrolled', top > 8)
      }}>
        <DurableStorageNotice />
        {cloudBackup && <SafeRender name="Cloud backup" fallback={null}><CloudBackupHost bn={bn} /></SafeRender>}
        {children}
      </main>
      <nav className="shell-nav" aria-label={bn ? 'প্রধান নেভিগেশন' : 'Main navigation'}>
        <div className="bottom-nav">
          <div className="shell-dock">
            <div className="shell-destinations">
              {destinations.map(({ path, icon: Icon, en, bn: label }) => (
                <Link key={path} href={`${path}/`} prefetch={false} scroll={false} className="shell-destination" aria-current={route === path ? 'page' : undefined}
                  onFocus={() => { if (route !== path) router.prefetch(`${path}/`) }} onPointerDown={() => { if (route !== path) router.prefetch(`${path}/`) }}
                  onClick={() => { if (android && route !== path) void triggerHaptic('light') }}>
                  <span className="shell-symbol"><Icon size={20} aria-hidden="true" /></span><span>{bn ? label : en}</span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </nav>
      {searchOpen && <SearchPanel bn={bn} onClose={closeSearch} onNavigate={() => setSearchOpen(false)} />}
      {calculatorEnabled && <SafeRender name="Calculator"><CalculatorModal /></SafeRender>}
      {android && <SafeRender name="Quick capture"><CaptureInbox /></SafeRender>}
      <SafeRender name="Prayer reminders"><PrayerReminderSync /></SafeRender>
    </div>
  )
}

function LaunchShell({ children }: { children: React.ReactNode }) {
  useTheme()
  return <AppLockGate fallback={<StartupIntro />}><PrivateShell>{children}</PrivateShell></AppLockGate>
}

export default function TabsShell({ children }: { children: React.ReactNode }) {
  return <SafeRender name="Application shell" fallback={<StartupIntro failed />}><LaunchShell>{children}</LaunchShell></SafeRender>
}
