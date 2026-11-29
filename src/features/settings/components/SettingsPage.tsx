'use client'
// src/app/(tabs)/settings/page.tsx
import { todayISO } from '@/lib/utils/helpers'

import { useEffect, useMemo, useState, useCallback, useRef } from 'react'
import dynamic from 'next/dynamic'
import Image from 'next/image'
import {
  Sun, Moon, Monitor, Globe, Lock, Download,
  Trash2, ChevronDown, Check, Shield,
  Info, Palette, Bell, Eye, EyeOff, X, ExternalLink,
  Smartphone, Clock, ShieldCheck, ShieldAlert, HardDrive,
  DownloadCloud, UploadCloud, FileSpreadsheet, Database,
  Key, Share2, Search, MoonStar, Sun as SunIcon,
  ShieldBan, Fingerprint, Wifi, Activity, BatteryFull,
  Server, HardDrive as HDD, User, ChevronRight, ChevronLeft,
  Heart, Cloud, Mail
} from 'lucide-react'
import { saveAppLock, useSettingsStore, type Theme, type Language } from '@/features/settings/store/settingsStore'
import { usePrefsStore } from '@/features/namaz/store/prefsStore'
import { useLogsStore } from '@/features/namaz/store/logsStore'
import { useTaskStore } from '@/lib/store/taskStore'
import { useMoneyStore } from '@/features/money/store/moneyStore'
import { clearDeviceData, getDeviceDataKeys } from '@/lib/backup/device-data'
import { BACKUP_META_KEYS } from '@/lib/backup/types'
import '@/features/settings/settings.css'
import { getBiometricStatus, verifyDeviceBiometric } from '@/features/settings/utils/biometricAuth'
import { checkPinAttempt, hashPin, isLegacyPinHash, normalizePin, pinRetryUntil, resetPinRetries, validPin } from '@/features/settings/utils/security'
import { cancelAllAppNotifications, cancelCategoryAppNotifications, requestAppNotificationPermission } from '@/lib/native/notifications'

const CloudSyncCard = dynamic(() => import('@/components/settings/CloudSyncCard'), { ssr: false })
const BackupManagerDialog = dynamic(() => import('@/components/settings/BackupManagerDialog'), { ssr: false })
const QuickTransferDialog = dynamic(() => import('@/components/sync/QuickTransferDialog'), { ssr: false })

const PRIVACY_URL = "https://ahmed-jishan.github.io/selfsync-privacy/";

// ==================== Translations ====================
const translations = {
  bn: {
    customize: 'কাস্টমাইজ করুন',
    settings: 'সেটিংস',
    sub: 'অ্যাপের পছন্দ ও ডেটা নিয়ন্ত্রণ করুন',
    theme: 'থিম',
    themeLight: 'আলো',
    themeDark: 'অন্ধকার',
    themeSystem: 'সিস্টেম',
    langCurrency: 'ভাষা ও মুদ্রা',
    language: 'ভাষা',
    bnLabel: 'বাংলা',
    enLabel: 'English',
    currency: 'মুদ্রা',
    bdtLabel: '৳ BDT',
    usdLabel: '$ USD',
    notifications: 'নোটিফিকেশন',
    appNotifications: 'অ্যাপ নোটিফিকেশন',
    appNotificationsSub: 'টাস্ক ও মানি অ্যালার্ট দেখাবে',
    namazReminder: 'নামাজের রিমাইন্ডার',
    namazSub: 'সময় হলে জানাবে',
    taskAlerts: 'টাস্ক রিমাইন্ডার',
    taskAlertsSub: 'ডেডলাইন হলে জানাবে',
    moneyAlerts: 'মানি অ্যালার্ট',
    moneyAlertsSub: 'বাজেট, লোন, সাবস্ক্রিপশন',
    quietHours: 'কুইয়েট আওয়ার্স',
    quietHoursSub: 'এই সময়ে নোটিফিকেশন নীরব থাকবে',
    quietStart: 'শুরু',
    quietEnd: 'শেষ',
    calculatorToggle: 'টাকার ক্যালকুলেটর',
    calculatorSub: 'মানি পেজে ক্যালকুলেটর দেখাবে',
    security: 'নিরাপত্তা',
    pinLock: 'PIN লক',
    pinActive: 'সক্রিয় আছে ✓',
    pinInactive: 'নিষ্ক্রিয়',
    biometricLock: 'ফোন লক দিয়ে খুলুন',
    biometricActive: 'ফোনের পরিচয় যাচাই সক্রিয়',
    biometricInactive: 'আঙুলের ছাপ বা ফোনের লক ব্যবহার করুন',
    biometricNeedsPin: 'বিকল্প হিসেবে আগে অ্যাপ PIN সেট করুন',
    biometricUnavailable: 'ফোনের পরিচয় যাচাই হয়নি। অ্যাপ PIN চালু আছে।',
    toastBiometricOn: 'ফোন লক দিয়ে খোলা চালু হয়েছে',
    toastBiometricOff: 'ফোন লক দিয়ে খোলা বন্ধ হয়েছে',
    autoLock: 'অটো লক',
    autoLockSub: 'নির্দিষ্ট সময় নিষ্ক্রিয় থাকলে লক হবে',
    dataManage: 'ডেটা ব্যবস্থাপনা',
    backup: 'ব্যাকআপ করুন',
    backupSub: 'ব্যক্তিগত JSON ফাইল বানান; পাসওয়ার্ড ও ফোন লক বাদ থাকে',
    exportCsv: 'CSV এক্সপোর্ট',
    exportCsvSub: 'টাস্ক ও মানি ডেটা বের করুন',
    restore: 'ডেটা পুনরুদ্ধার করুন',
    restoreSub: 'প্রথমে প্রিভিউ দেখুন; নিশ্চিত না করলে কিছু বদলাবে না',
    clearData: 'এই ডিভাইসের SelfSync ডেটা মুছুন',
    clearSub: 'স্থানীয় রেকর্ড, সেটিংস ও রিকভারি কপি',
    about: 'অ্যাপ সম্পর্কে',
    privacyPolicy: 'Privacy Policy',
    privacyPolicySub: 'Open app privacy details',
    version: 'সংস্করণ ১.২.১ · লোকাল-ফার্স্ট',
    storageUsed: 'স্থানীয় রেকর্ডের আনুমানিক আকার',
    dataSummary: 'ডেটা সারাংশ',
    localNote: 'কাজ, নোট ও হিসাব এই ডিভাইসে থাকে। অনলাইন কুরআন, অবস্থান অনুসন্ধান, বাজারদর, Google বা দ্রুত স্থানান্তর ব্যবহার করলে সংশ্লিষ্ট সেবার সঙ্গে সংযোগ হয়। অ্যাপ PIN পর্দা লক করে, সংরক্ষিত ডেটা এনক্রিপ্ট করে না।',
    exportTitle: 'CSV এক্সপোর্ট',
    exportTasks: 'টাস্ক CSV ডাউনলোড',
    exportMoney: 'মানি CSV ডাউনলোড',
    clearTitle: 'এই ডিভাইসের SelfSync ডেটা মুছবেন?',
    clearBody: 'এই ডিভাইসের কাজ, মানি, নামাজ, তাসবিহ, নোট (পাসওয়ার্ড নোটসহ), স্বাস্থ্য, যাকাত, PIN, স্থানীয় অ্যাকাউন্ট তথ্য, মেইল Undo, ক্যাশ ও রিকভারি কপি মুছে যাবে। ডাউনলোড করা ফাইল, Drive, Gmail বা অন্য অ্যাপের ডেটা মুছবে না। এটি ফেরানো যাবে না।',
    clearConfirm: 'মুছে ফেলুন',
    cancel: 'বাতিল করুন',
    pinSetupTitle: 'PIN সেট করুন',
    pinEnter: '৪ থেকে ৬ সংখ্যার নতুন PIN দিন',
    pinConfirm: 'আবার PIN দিন (নিশ্চিত করুন)',
    pinNext: 'পরবর্তী',
    pinSave: 'সংরক্ষণ করুন',
    pinDisableTitle: 'PIN বন্ধ করুন',
    pinDisableConfirm: 'বর্তমান PIN দিন',
    pinDisableBtn: 'PIN বন্ধ করুন',
    pinErrorShort: 'শুধু ৪ থেকে ৬টি সংখ্যা দিন',
    pinErrorMismatch: 'PIN মেলেনি',
    pinErrorWrong: 'ভুল PIN',
    toastPinSet: 'PIN সেট হয়েছে ✓',
    toastPinRemoved: 'PIN মুছে ফেলা হয়েছে',
    toastNotifBlocked: 'ব্রাউজার নোটিফিকেশন অনুমতি দেয়নি',
    greetingMorning: 'সুপ্রভাত',
    greetingAfternoon: 'শুভ অপরাহ্ন',
    greetingEvening: 'শুভ সন্ধ্যা',
    secNotifications: 'আপনার সতর্কতা ও রিমাইন্ডার নিয়ন্ত্রণ করুন',
    secSecurity: 'PIN ও বায়োমেট্রিক দিয়ে অ্যাপ সুরক্ষিত করুন',
    secData: 'ব্যাকআপ, রিস্টোর ও ডেটা এক্সপোর্ট',
    secAbout: 'অ্যাপ সংক্রান্ত তথ্য',
    searchPlaceholder: 'সেটিংস খুঁজুন...',
    healthDesc: 'এই ডিভাইসে শেষ যাচাইয়ের তথ্য',
    darkMode: 'ডার্ক মোড',
    quickTheme: 'থিম',
    quickSecurity: 'সুরক্ষা',
    quickNotifications: 'নোটিফিকেশন',
    dataHealth: 'ডেটা হেল্থ',
  },
  en: {
    customize: 'Customize',
    settings: 'Settings',
    sub: 'Control app preferences & data',
    theme: 'Theme',
    themeLight: 'Light',
    themeDark: 'Dark',
    themeSystem: 'System',
    langCurrency: 'Language & Currency',
    language: 'Language',
    bnLabel: 'বাংলা',
    enLabel: 'English',
    currency: 'Currency',
    bdtLabel: '৳ BDT',
    usdLabel: '$ USD',
    notifications: 'Notifications',
    appNotifications: 'App notifications',
    appNotificationsSub: 'Task & money alerts',
    namazReminder: 'Prayer Reminders',
    namazSub: 'Notify at prayer times',
    taskAlerts: 'Task reminders',
    taskAlertsSub: 'Notify when tasks are due',
    moneyAlerts: 'Money alerts',
    moneyAlertsSub: 'Budget, loans, subscriptions',
    quietHours: 'Quiet hours',
    quietHoursSub: 'Silence notifications during this window',
    quietStart: 'Start',
    quietEnd: 'End',
    calculatorToggle: 'Money calculator',
    calculatorSub: 'Show the calculator in Money',
    security: 'Security',
    pinLock: 'PIN Lock',
    pinActive: 'Active ✓',
    pinInactive: 'Disabled',
    biometricLock: 'Unlock with device authentication',
    biometricActive: 'Device authentication enabled',
    biometricInactive: 'Use fingerprint / phone lock',
    biometricNeedsPin: 'Set a PIN first to keep fallback unlock available',
    biometricUnavailable: 'Device authentication did not complete. Your app PIN still works.',
    toastBiometricOn: 'Device authentication enabled',
    toastBiometricOff: 'Device authentication disabled',
    autoLock: 'Auto lock',
    autoLockSub: 'Lock after inactivity',
    dataManage: 'Data Management',
    backup: 'Backup',
    backupSub: 'Export a private JSON file without passwords or device locks',
    exportCsv: 'Export CSV',
    exportCsvSub: 'Download tasks & money data',
    restore: 'Restore Data',
    restoreSub: 'Preview a file before choosing what to restore',
    clearData: 'Erase SelfSync Device Data',
    clearSub: 'Local records, settings and recovery copies',
    about: 'About',
    privacyPolicy: 'Privacy Policy',
    privacyPolicySub: 'Open app privacy details',
    version: 'Version 1.2.1 · Local-first',
    storageUsed: 'Estimated local record size',
    dataSummary: 'Data summary',
    localNote: 'Tasks, notes and finances are stored on this device. Online Quran, location lookups, market rates, Google services and fast transfers contact their providers when used. An app PIN locks the screen; it does not encrypt local records.',
    exportTitle: 'Export CSV',
    exportTasks: 'Download tasks CSV',
    exportMoney: 'Download money CSV',
    clearTitle: 'Erase SelfSync data on this device?',
    clearBody: 'Erases this device’s tasks, money, prayers, tasbih, notes (including password notes), health, Zakat, PIN, local account data, mail Undo, caches and recovery copies. Downloaded files, Drive, Gmail and other apps are not erased. This cannot be undone.',
    clearConfirm: 'Delete',
    cancel: 'Cancel',
    pinSetupTitle: 'Set PIN',
    pinEnter: 'Enter a new 4 to 6 digit PIN',
    pinConfirm: 'Confirm PIN',
    pinNext: 'Next',
    pinSave: 'Save',
    pinDisableTitle: 'Disable PIN',
    pinDisableConfirm: 'Enter current PIN',
    pinDisableBtn: 'Disable PIN',
    pinErrorShort: 'Use 4 to 6 digits only',
    pinErrorMismatch: 'PINs do not match',
    pinErrorWrong: 'Wrong PIN',
    toastPinSet: 'PIN set ✓',
    toastPinRemoved: 'PIN removed',
    toastNotifBlocked: 'Browser notification permission denied',
    greetingMorning: 'Good Morning',
    greetingAfternoon: 'Good Afternoon',
    greetingEvening: 'Good Evening',
    secNotifications: 'Manage your alerts & reminders',
    secSecurity: 'Secure your app with PIN & biometric',
    secData: 'Backup, restore & export your data',
    secAbout: 'App information & privacy',
    searchPlaceholder: 'Search settings...',
    healthDesc: 'Verification history on this device',
    darkMode: 'Dark Mode',
    quickTheme: 'Theme',
    quickSecurity: 'Security',
    quickNotifications: 'Notifications',
    dataHealth: 'Data Health',
  }
}

// ==================== Section Definitions ====================
interface SectionDef {
  id: string
  icon: React.ReactNode
  titleKey: string
  descKey?: string
}

const sectionDefs = (t: typeof translations.en): SectionDef[] => [
  { id: 'theme', icon: <Palette size={16} />, titleKey: t.theme },
  { id: 'lang', icon: <Globe size={16} />, titleKey: t.langCurrency },
  { id: 'notifications', icon: <Bell size={16} />, titleKey: t.notifications, descKey: t.secNotifications },
  { id: 'security', icon: <Shield size={16} />, titleKey: t.security, descKey: t.secSecurity },
  { id: 'data', icon: <Download size={16} />, titleKey: t.dataManage, descKey: t.secData },
  { id: 'about', icon: <Info size={16} />, titleKey: t.about, descKey: t.secAbout },
]

// ==================== Helper ====================
function getGreeting(language: Language): string {
  const hour = new Date().getHours()
  const t = translations[language]
  if (hour < 12) return t.greetingMorning
  if (hour < 17) return t.greetingAfternoon
  return t.greetingEvening
}

const csvEscape = (value: string) => {
  if (value.includes('"') || value.includes(',') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

const buildCsv = (rows: string[][]) => rows.map((row) => row.map(csvEscape).join(',')).join('\n')

const downloadCsv = (filename: string, rows: string[][]) => {
  const blob = new Blob([buildCsv(rows)], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

// ==================== Main Page ====================
export default function SettingsPage() {
  const {
    language,
    theme,
    currency,
    currency_symbol,
    pinEnabled,
    pinHash,
    biometricLockEnabled,
    notificationsEnabled,
    calculatorEnabled,
    notificationCategories,
    quietHoursEnabled,
    quietHoursStart,
    quietHoursEnd,
    autoLockEnabled,
    autoLockMinutes,
    update
  } = useSettingsStore()

  const remindersEnabled = usePrefsStore((s) => s.remindersEnabled)
  const setReminderPrefs = usePrefsStore((s) => s.setReminderPrefs)

  const tasks = useTaskStore((s) => s.tasks)
  const transactions = useMoneyStore((s) => s.transactions)
  const loans = useMoneyStore((s) => s.loans)
  const budgets = useMoneyStore((s) => s.budgets)
  const savingsGoals = useMoneyStore((s) => s.savingsGoals)
  const subscriptions = useMoneyStore((s) => s.subscriptions)
  const prayerLogs = useLogsStore((s) => s.logs)
  const lastDriveBackup = useSettingsStore((s) => s.lastVerifiedBackupAt)

  const t = translations[language]
  const greeting = getGreeting(language)

  const [showPinSetup, setShowPinSetup] = useState(false)
  const [showPinDisable, setShowPinDisable] = useState(false)
  const [enableBiometricAfterPin, setEnableBiometricAfterPin] = useState(false)
  const [biometricChecking, setBiometricChecking] = useState(false)
  const [showClearModal, setShowClearModal] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [showExportModal, setShowExportModal] = useState(false)
  const [backupAction, setBackupAction] = useState<'menu' | 'export' | 'import' | null>(null)
  const [fileRestoredAt, setFileRestoredAt] = useState<string | null>(null)
  const [storageSize, setStorageSize] = useState<string | null>(null)
  const [showQuickTransfer, setShowQuickTransfer] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set())
  const [showSearch, setShowSearch] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const openQuickTransfer = () => setShowQuickTransfer(true)
    window.addEventListener('selfsync-open-quick-transfer', openQuickTransfer)
    return () => window.removeEventListener('selfsync-open-quick-transfer', openQuickTransfer)
  }, [])

  const showToast = (msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(null), 2800)
  }

  const handleBiometricToggle = async (next: boolean) => {
    if (biometricChecking) return
    if (!next) {
      update({ biometricLockEnabled: false })
      showToast(t.toastBiometricOff)
      return
    }

    if (!pinEnabled || !pinHash) {
      setEnableBiometricAfterPin(true)
      setShowPinSetup(true)
      showToast(t.biometricNeedsPin)
      return
    }

    setBiometricChecking(true)
    const status = await getBiometricStatus()
    const verified = status.available && await verifyDeviceBiometric()
    setBiometricChecking(false)
    if (verified && useSettingsStore.getState().pinEnabled) update({ biometricLockEnabled: true })
    showToast(verified ? t.toastBiometricOn : t.biometricUnavailable)
  }

  const handleClearData = async () => {
    if (clearing) return
    setClearing(true)
    try {
      const { replaceNativePrayerAlarms } = await import('@/lib/native/azan')
      await replaceNativePrayerAlarms([])
      await cancelAllAppNotifications()
      clearDeviceData()
      window.location.reload()
    } catch {
      setClearing(false)
      showToast(language === 'bn' ? 'ডেটা মোছা সম্পূর্ণ হয়নি।' : 'Device erase did not complete.')
    }
  }

  const dataSummary = useMemo(() => {
    const taskCount = tasks.length
    const moneyCount = transactions.length + loans.length + budgets.length + savingsGoals.length + subscriptions.length
    const namazCount = Object.keys(prayerLogs).length
    return language === 'bn'
      ? `টাস্ক ${taskCount} · মানি ${moneyCount} · নামাজের দিন ${namazCount}`
      : `Tasks ${taskCount} · Money ${moneyCount} · Prayer days ${namazCount}`
  }, [budgets.length, language, loans.length, prayerLogs, savingsGoals.length, subscriptions.length, tasks.length, transactions.length])

  const handleExportTasksCsv = () => {
    const rows: string[][] = [
      ['title', 'priority', 'status', 'completed', 'dueDate', 'createdAt', 'updatedAt'],
      ...tasks.map((task) => [
        task.title,
        task.priority,
        task.status,
        String(task.completed),
        task.dueDate || '',
        task.createdAt,
        task.updatedAt,
      ]),
    ]
    downloadCsv(`selfsync-tasks-${todayISO()}.csv`, rows)
    setShowExportModal(false)
  }

  const handleExportMoneyCsv = () => {
    const rows: string[][] = [
      ['date', 'type', 'amount', 'category', 'note', 'walletId'],
      ...transactions.map((txn) => [
        txn.date,
        txn.type,
        String(txn.amount),
        txn.category,
        txn.note || '',
        txn.walletId || '',
      ]),
    ]
    downloadCsv(`selfsync-money-${todayISO()}.csv`, rows)
    setShowExportModal(false)
  }

  const handlePrayerReminderToggle = async (next: boolean) => {
    if (!next) {
      setReminderPrefs(false)
      update({ notificationCategories: { ...notificationCategories, prayer: false } })
      await cancelCategoryAppNotifications('prayer')
      return
    }
    const permission = await requestAppNotificationPermission()
    if (permission !== 'granted') {
      showToast(t.toastNotifBlocked)
      return
    }
    if (!notificationsEnabled) update({ notificationsEnabled: true })
    update({ notificationCategories: { ...notificationCategories, prayer: true } })
    setReminderPrefs(true)
  }

  const handleNotificationsToggle = async (next: boolean) => {
    if (!next) {
      update({ notificationsEnabled: false })
      setReminderPrefs(false)
      await cancelAllAppNotifications().catch(() => undefined)
      return
    }

    const permission = await requestAppNotificationPermission()
    if (permission !== 'granted') {
      update({ notificationsEnabled: false })
      showToast(t.toastNotifBlocked)
      return
    }
    update({ notificationsEnabled: true })
  }

  const handleNotificationCategoryToggle = async (category: keyof typeof notificationCategories, next: boolean) => {
    if (next && await requestAppNotificationPermission() !== 'granted') { showToast(t.toastNotifBlocked); return }
    const settings = useSettingsStore.getState()
    update({ notificationsEnabled: next || settings.notificationsEnabled, notificationCategories: { ...settings.notificationCategories, [category]: next } })
    if (!next) await cancelCategoryAppNotifications(category)
  }

  useEffect(() => {
    try {
      setFileRestoredAt(localStorage.getItem(BACKUP_META_KEYS.lastFileCheck))
      const bytes = getDeviceDataKeys(localStorage).reduce((n, key) => n + new Blob([key, localStorage.getItem(key) ?? '']).size, 0)
      setStorageSize(`${(bytes / 1024).toFixed(1)} KiB`)
    } catch { setStorageSize(null) }
  }, [backupAction, dataSummary])

  // Toggle section collapse
  const toggleSection = (id: string) => {
    setCollapsedSections(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // Spotlight search
  const sectionDefsList = useMemo(() => sectionDefs(t), [t])
  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return []
    const q = searchQuery.toLowerCase()
    return sectionDefsList.filter(s => {
      const title = s.titleKey.toLowerCase()
      const desc = s.descKey?.toLowerCase() || ''
      return title.includes(q) || desc.includes(q)
    })
  }, [searchQuery, sectionDefsList])

  const handleSearchSelect = (id: string) => {
    setSearchQuery('')
    setShowSearch(false)
    // Scroll to section
    const el = document.getElementById(`st-section-${id}`)
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const handleQuickSearch = () => {
    setShowSearch(true)
    setTimeout(() => searchRef.current?.focus(), 100)
  }

  return (
    <div className="st-root">
      {/* SVG Defs for gradients */}
      <svg className="st-svg-defs" aria-hidden="true">
        <defs>
          <linearGradient id="st-ring-grad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="var(--st-accent)" />
            <stop offset="100%" stopColor="var(--st-accent-2)" />
          </linearGradient>
        </defs>
      </svg>

      {/* Header */}
      <div className="st-header">
        <div className="st-header-bg" />
        <div className="st-header-inner">
          <p className="st-header-eyebrow">{t.customize}</p>
          <h1 className="st-header-title">{t.settings}</h1>
          <p className="st-header-sub">{t.sub}</p>
        </div>
      </div>

      {/* Premium Profile Hub with Integrated Search (moved into .st-body) */}

      <div className="st-body">
        {/* Quick Toggle Dock */}
        <div className="st-quick-dock">
          <button
            className={`st-quick-dock-pill ${theme === 'dark' ? 'st-quick-dock-pill--active' : ''}`}
            onClick={() => update({ theme: theme === 'dark' ? 'light' : 'dark' as Theme })}
          >
            {theme === 'dark' ? <MoonStar size={14} /> : <SunIcon size={14} />}
            {t.quickTheme}
          </button>
          <button
            className={`st-quick-dock-pill ${pinEnabled ? 'st-quick-dock-pill--active' : ''}`}
            onClick={() => pinEnabled ? setShowPinDisable(true) : setShowPinSetup(true)}
          >
            <Shield size={14} />
            {t.quickSecurity}
          </button>
          <button
            className="st-quick-dock-pill"
            onClick={() => { window.location.href = '/mail/' }}
          >
            <Mail size={14} />
            {language === 'bn' ? 'মেইলবক্স ও মেইল পরিষ্কার' : 'Mailbox & cleanup'}
          </button>
          <button
            className={`st-quick-dock-pill ${notificationsEnabled ? 'st-quick-dock-pill--active' : ''}`}
            onClick={() => { void handleNotificationsToggle(!notificationsEnabled) }}
          >
            <Bell size={14} />
            {t.quickNotifications}
          </button>
          <button
            className="st-quick-dock-pill"
            onClick={handleQuickSearch}
          >
            <Search size={14} />
            {language === 'bn' ? 'খুঁজুন' : 'Search'}
          </button>
        </div>
        {/* Premium Profile Hub with Integrated Search */}
        <div className="st-profile-hub">
          <div className="st-profile-hub-top">
            <div className="st-profile-avatar-wrap">
              <div className="st-profile-avatar">
                <span>AJ</span>
              </div>
              <div className="st-profile-avatar-badge" />
            </div>
            <div className="st-profile-info">
              <div className="st-profile-greeting">{greeting} 👋</div>
              <div className="st-profile-sub">{language === 'bn' ? 'আপনার সেটিংস, আপনার পছন্দ' : 'Your settings, your way'}</div>
            </div>
            <div className="st-profile-stats">
              <div className="st-profile-stat-badge">
                <Database size={9} />
                {language === 'bn' ? 'স্থানীয়' : 'Local'}
              </div>
            </div>
          </div>
          
          {/* Search integrated inside profile hub */}
          <div className="st-profile-search">
            <div className="st-spotlight-input-wrap">
              <span className="st-spotlight-icon">
                <Search size={14} />
              </span>
              <input
                ref={searchRef}
                className="st-spotlight-input"
                type="text"
                placeholder={t.searchPlaceholder}
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value)
                  setShowSearch(true)
                }}
                onFocus={() => setShowSearch(true)}
                onBlur={() => setTimeout(() => setShowSearch(false), 200)}
              />
              <button
                className={`st-spotlight-clear ${searchQuery ? 'st-spotlight-clear--visible' : ''}`}
                onClick={() => {
                  setSearchQuery('')
                  setShowSearch(false)
                }}
                aria-label="Clear search"
              >
                <X size={12} />
              </button>
            </div>
            {showSearch && searchQuery && (
              <div className="st-spotlight-results">
                {searchResults.length > 0 ? (
                  searchResults.map((s) => (
                    <button
                      key={s.id}
                      className="st-spotlight-result-item"
                      onMouseDown={() => handleSearchSelect(s.id)}
                    >
                      <span className="st-spotlight-result-icon">
                        {s.icon}
                      </span>
                      <span>{s.titleKey}</span>
                    </button>
                  ))
                ) : (
                  <div className="st-spotlight-no-results">
                    {language === 'bn' ? 'কোনো ফলাফল পাওয়া যায়নি' : 'No results found'}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        {/* Theme */}
        <Section
          id="theme"
          icon={<Palette size={16} />}
          title={t.theme}
          collapsed={collapsedSections.has('theme')}
          onToggle={() => toggleSection('theme')}
        >
          <div className="st-theme-grid">
            {[
              { val: 'light' as Theme, icon: <Sun size={22} />, label: t.themeLight },
              { val: 'dark' as Theme,  icon: <Moon size={22} />, label: t.themeDark },
              { val: 'system' as Theme, icon: <Monitor size={22} />, label: t.themeSystem },
            ].map(({ val, icon, label }) => (
              <button
                key={val}
                className={`st-theme-btn ${theme === val ? 'st-theme-btn--on' : ''}`}
                onClick={() => update({ theme: val })}
              >
                <span className="st-theme-icon">{icon}</span>
                <span className="st-theme-label">{label}</span>
                {theme === val && <span className="st-theme-check"><Check size={10} /></span>}
              </button>
            ))}
          </div>
        </Section>

        {/* Language & Currency */}
        <Section
          id="lang"
          icon={<Globe size={16} />}
          title={t.langCurrency}
          collapsed={collapsedSections.has('lang')}
          onToggle={() => toggleSection('lang')}
        >
          <RowToggle
            label={t.language}
            left={t.bnLabel}
            right={t.enLabel}
            active={language === 'bn'}
            onLeft={() => update({ language: 'bn' })}
            onRight={() => update({ language: 'en' })}
          />
          <div className="st-divider" />
          <RowToggle
            label={t.currency}
            left={t.bdtLabel}
            right={t.usdLabel}
            active={currency === 'BDT'}
            onLeft={() => update({ currency: 'BDT', currency_symbol: '৳' })}
            onRight={() => update({ currency: 'USD', currency_symbol: '$' })}
          />
        </Section>

        {/* Notifications */}
        <Section
          id="notifications"
          icon={<Bell size={16} />}
          title={t.notifications}
          desc={t.secNotifications}
          collapsed={collapsedSections.has('notifications')}
          onToggle={() => toggleSection('notifications')}
        >
          <RowSwitch
            icon={<Bell size={14} />}
            iconType="accent"
            label={t.appNotifications}
            sub={t.appNotificationsSub}
            value={notificationsEnabled}
            onChange={handleNotificationsToggle}
          />
          <div className="st-divider" />
          <RowSwitch
            icon={<Bell size={14} />}
            iconType="accent"
            label={t.taskAlerts}
            sub={t.taskAlertsSub}
            value={notificationCategories.tasks}
            onChange={v => handleNotificationCategoryToggle('tasks', v)}
          />
          <div className="st-divider" />
          <RowSwitch
            icon={<Bell size={14} />}
            iconType="accent"
            label={t.moneyAlerts}
            sub={t.moneyAlertsSub}
            value={notificationCategories.money}
            onChange={v => handleNotificationCategoryToggle('money', v)}
          />
          <div className="st-divider" />
          <RowSwitch
            icon={<Bell size={14} />}
            iconType="accent"
            label={t.namazReminder}
            sub={t.namazSub}
            value={remindersEnabled}
            onChange={handlePrayerReminderToggle}
          />
          <div className="st-divider" />
          <RowSwitch
            icon={<Clock size={14} />}
            iconType="neutral"
            label={t.quietHours}
            sub={t.quietHoursSub}
            value={quietHoursEnabled}
            onChange={v => update({ quietHoursEnabled: v })}
          />
          {quietHoursEnabled && (
            <div className="st-time-row">
              <div className="st-time-label">{t.quietStart}</div>
              <input
                className="st-time-input"
                type="time"
                value={quietHoursStart}
                onChange={(e) => update({ quietHoursStart: e.target.value })}
              />
              <div className="st-time-label">{t.quietEnd}</div>
              <input
                className="st-time-input"
                type="time"
                value={quietHoursEnd}
                onChange={(e) => update({ quietHoursEnd: e.target.value })}
              />
            </div>
          )}
          <div className="st-divider" />
          <RowSwitch
            icon={<Smartphone size={14} />}
            iconType="neutral"
            label={t.calculatorToggle}
            sub={t.calculatorSub}
            value={calculatorEnabled}
            onChange={v => update({ calculatorEnabled: v })}
          />
        </Section>

        {/* Security */}
        <Section
          id="security"
          icon={<Shield size={16} />}
          title={t.security}
          desc={t.secSecurity}
          collapsed={collapsedSections.has('security')}
          onToggle={() => toggleSection('security')}
        >
          {/* Security Status Card */}
          <div className="st-security-card">
            <div className={`st-security-icon-box ${pinEnabled ? 'st-security-icon-box--locked' : 'st-security-icon-box--unlocked'}`}>
              {pinEnabled ? <ShieldCheck size={22} /> : <ShieldAlert size={22} />}
            </div>
            <div className="st-security-info">
              <div className="st-security-label">
                {pinEnabled
                  ? (language === 'bn' ? 'অ্যাপ লক সক্রিয়' : 'App lock enabled')
                  : (language === 'bn' ? 'অ্যাপ লক বন্ধ' : 'App lock off')}
              </div>
              <div className="st-security-status">
                <span className={`st-security-dot ${pinEnabled ? 'st-security-dot--active' : 'st-security-dot--inactive'}`} />
                {pinEnabled
                  ? (biometricLockEnabled ? (language === 'bn' ? 'PIN অথবা ফোন লক' : 'PIN or device authentication') : (language === 'bn' ? 'শুধু অ্যাপ PIN' : 'App PIN only'))
                  : (language === 'bn' ? 'কোনো PIN সেট করা নেই' : 'No PIN set')}
              </div>
            </div>
          </div>
          <RowArrow
            icon={<Key size={14} />}
            iconType="accent"
            label={t.pinLock}
            sub={pinEnabled ? t.pinActive : t.pinInactive}
            accent={pinEnabled}
            onClick={() => pinEnabled ? setShowPinDisable(true) : setShowPinSetup(true)}
          />
          <div className="st-divider" />
          <RowSwitch
            icon={<Smartphone size={14} />}
            iconType="accent"
            label={t.biometricLock}
            sub={biometricChecking ? (language === 'bn' ? 'যাচাই হচ্ছে…' : 'Checking…') : biometricLockEnabled ? t.biometricActive : t.biometricInactive}
            value={biometricLockEnabled}
            onChange={handleBiometricToggle}
          />
          <div className="st-divider" />
          <RowSwitch
            icon={<Clock size={14} />}
            iconType="neutral"
            label={t.autoLock}
            sub={t.autoLockSub}
            value={autoLockEnabled}
            onChange={v => { if (v && !pinEnabled) { setShowPinSetup(true); return } update({ autoLockEnabled: v }) }}
          />
          {autoLockEnabled && (
            <RowChoice
              label=""
              options={[5, 10, 15, 30]}
              value={autoLockMinutes}
              onChange={(value) => update({ autoLockMinutes: value })}
            />
          )}
        </Section>

        <Section
          id="health"
          icon={<Heart size={16} />}
          title={t.dataHealth}
          desc={t.healthDesc}
          collapsed={collapsedSections.has('health')}
          onToggle={() => toggleSection('health')}
        >
          <div className="st-health-score">
            <div className="st-health-score-info">
              <div className="st-health-score-title">{language === 'bn' ? 'সর্বশেষ যাচাইকৃত Drive ব্যাকআপ' : 'Last verified Drive backup'}</div>
              <div className="st-health-score-desc">
                {lastDriveBackup && Number.isFinite(Date.parse(lastDriveBackup)) ? new Date(lastDriveBackup).toLocaleString() : language === 'bn' ? 'যাচাইয়ের রেকর্ড নেই' : 'No verified backup recorded'}
              </div>
              <div className="st-health-score-title">{language === 'bn' ? 'সর্বশেষ যাচাইকৃত ফাইল রিস্টোর' : 'Last verified file restore'}</div>
              <div className="st-health-score-desc">
                {fileRestoredAt && Number.isFinite(Date.parse(fileRestoredAt)) ? new Date(fileRestoredAt).toLocaleString() : language === 'bn' ? 'যাচাইয়ের রেকর্ড নেই' : 'No verified restore recorded'}
              </div>
            </div>
          </div>
        </Section>

        {/* Cloud & Sync */}
        <Section
          id="cloud"
          icon={<Cloud size={16} />}
          title={language === 'bn' ? 'ড্রাইভ ব্যাকআপ' : 'Drive backups'}
          desc={language === 'bn' ? 'নিজে ব্যাকআপ সংরক্ষণ ও পুনরুদ্ধার করুন' : 'Save or restore a backup manually'}
          collapsed={collapsedSections.has('cloud')}
          onToggle={() => toggleSection('cloud')}
        >
          {!collapsedSections.has('cloud') && <CloudSyncCard />}
        </Section>

        {/* Data Management */}
        <Section
          id="data"
          icon={<Download size={16} />}
          title={t.dataManage}
          desc={t.secData}
          collapsed={collapsedSections.has('data')}
          onToggle={() => toggleSection('data')}
        >
          <RowArrow
            icon={<Share2 size={14} />}
            iconType="accent"
            label={language === 'bn' ? '⚡ কুইক ট্রান্সফার' : '⚡ Quick Transfer'}
            sub={language === 'bn' ? 'QR এর মাধ্যমে ডিভাইসে ডেটা স্থানান্তর' : 'Transfer data between devices via QR'}
            onClick={() => setShowQuickTransfer(true)}
          />
          <div className="st-divider" />
          <RowArrow
            icon={<UploadCloud size={14} />}
            iconType="gold"
            label={t.backup}
            sub={t.backupSub}
            onClick={() => setBackupAction('export')}
          />
          <div className="st-divider" />
          <RowArrow
            icon={<DownloadCloud size={14} />}
            iconType="gold"
            label={t.restore}
            sub={t.restoreSub}
            onClick={() => setBackupAction('import')}
          />
          <div className="st-divider" />
          <RowArrow
            icon={<FileSpreadsheet size={14} />}
            iconType="neutral"
            label={t.exportCsv}
            sub={t.exportCsvSub}
            onClick={() => setShowExportModal(true)}
          />
          <div className="st-divider" />
          <RowArrow
            icon={<Trash2 size={14} />}
            iconType="danger"
            label={t.clearData}
            sub={t.clearSub}
            danger
            onClick={() => setShowClearModal(true)}
          />
        </Section>

        {/* About */}
        <Section
          id="about"
          icon={<Info size={16} />}
          title={t.about}
          desc={t.secAbout}
          collapsed={collapsedSections.has('about')}
          onToggle={() => toggleSection('about')}
        >
          <div className="st-about-card">
            <Image src="/icons/icon-192.png" width={48} height={48} alt="SelfSync" className="st-about-logo-img" />
            <div>
              <p className="st-about-name">SelfSync</p>
              <p className="st-about-ver">{t.version}</p>
            </div>
          </div>

          <div className="st-storage-ring-section">
            <div className="st-storage-ring-info">
              <div className="st-storage-ring-label">
                <HardDrive size={14} />
                {' '}{t.storageUsed}
              </div>
              <div className="st-storage-ring-value">{storageSize ?? (language === 'bn' ? 'অজানা' : 'Not available')}</div>
              <div className="st-storage-breakdown">
                <span className="st-storage-tag">
                  <span className="st-storage-tag-dot" style={{ background: 'var(--st-accent)' }} />
                  {t.dataSummary}
                </span>
                <span className="st-storage-tag">{dataSummary}</span>
              </div>
            </div>
          </div>

          <RowExternalLink label={t.privacyPolicy} sub={t.privacyPolicySub} href={PRIVACY_URL} />
          <div className="st-divider" />
          <div className="st-local-note">
            <Lock size={11} />
            {t.localNote}
          </div>
        </Section>

        <div style={{ height: 40 }} />
      </div>

      {/* Modals */}
      {showPinSetup && (
        <PinSetupModal
          language={language}
          onClose={() => {
            setEnableBiometricAfterPin(false)
            setShowPinSetup(false)
          }}
          onSave={async (pin) => {
            const verifier = await hashPin(pin)
            const deviceVerified = enableBiometricAfterPin && (await getBiometricStatus()).available && await verifyDeviceBiometric()
            resetPinRetries()
            saveAppLock({ pinEnabled: true, pinHash: verifier, biometricLockEnabled: deviceVerified, autoLockEnabled: true })
            showToast(enableBiometricAfterPin && !deviceVerified ? t.biometricUnavailable : t.toastPinSet)
            setEnableBiometricAfterPin(false)
            setShowPinSetup(false)
          }}
        />
      )}
      {showPinDisable && (
        <PinDisableModal
          language={language}
          pinHash={pinHash}
          onClose={() => setShowPinDisable(false)}
          onConfirm={() => {
            resetPinRetries()
            saveAppLock({ pinEnabled: false, pinHash: undefined, biometricLockEnabled: false, autoLockEnabled: false })
            showToast(translations[language].toastPinRemoved)
            setShowPinDisable(false)
          }}
        />
      )}
      {showClearModal && (
        <ConfirmModal
          language={language}
          title={t.clearTitle}
          body={t.clearBody}
          confirmLabel={t.clearConfirm}
          confirmClass="mo-submit--exp"
          onConfirm={handleClearData}
          onClose={() => { if (!clearing) setShowClearModal(false) }}
          icon={<Trash2 size={22} />}
          danger
        />
      )}

      {showExportModal && (
        <ExportCsvModal
          language={language}
          onClose={() => setShowExportModal(false)}
          onExportTasks={handleExportTasksCsv}
          onExportMoney={handleExportMoneyCsv}
        />
      )}

      {backupAction && (
        <BackupManagerDialog
          open
          initialAction={backupAction}
          onClose={() => setBackupAction(null)}
        />
      )}

      {showQuickTransfer && (
        <QuickTransferDialog
          open={showQuickTransfer}
          onClose={() => setShowQuickTransfer(false)}
        />
      )}

      {toast && <div className="st-toast">{toast}</div>}
    </div>
  )
}

// ==================== Sub-components ====================
function Section({ id, icon, title, desc, children, collapsed, onToggle }: {
  id?: string;
  icon: React.ReactNode;
  title: string;
  desc?: string;
  children: React.ReactNode;
  collapsed?: boolean;
  onToggle?: () => void;
}) {
  const Header = onToggle ? 'button' : 'div'
  return (
    <div className="st-section" id={id ? `st-section-${id}` : undefined}>
      <Header
        aria-expanded={onToggle ? !collapsed : undefined}
        aria-controls={id ? `st-body-${id}` : undefined}
        style={{ width: '100%', textAlign: 'start' }}
        className={`st-section-head ${onToggle ? 'st-section-head--clickable' : ''}`}
        onClick={onToggle}
      >
        <span className="st-section-icon">{icon}</span>
        <span className="st-section-title-group">
          <span className="st-section-title">{title}</span>
          {desc && <span className="st-section-desc">{desc}</span>}
        </span>
        {onToggle && (
          <span className={`st-section-chevron ${collapsed ? '' : 'st-section-chevron--open'}`}>
            <ChevronDown size={16} />
          </span>
        )}
      </Header>
      <div id={id ? `st-body-${id}` : undefined} className={`st-section-body ${collapsed ? 'st-section-body--collapsed' : 'st-section-body--expanded'}`}>
        <div className="st-section-body-inner">
          {!collapsed && children}
        </div>
      </div>
    </div>
  )
}

function RowSwitch({ icon, iconType, label, sub, value, onChange }: {
  icon?: React.ReactNode;
  iconType?: 'accent' | 'success' | 'danger' | 'gold' | 'neutral';
  label: string;
  sub?: string;
  value: boolean;
  onChange: (v: boolean) => void
}) {
  return (
    <div className="st-row">
      {icon && (
        <span className={`st-row-icon st-row-icon--${iconType || 'neutral'}`}>
          {icon}
        </span>
      )}
      <div className="st-row-info">
        <span className="st-row-label">{label}</span>
        {sub && <span className="st-row-sub">{sub}</span>}
      </div>
      <button type="button" role="switch" aria-checked={value} className={`st-switch ${value ? 'st-switch--on' : ''}`} onClick={() => onChange(!value)} aria-label={label}>
        <span className="st-switch-thumb" />
      </button>
    </div>
  )
}

function RowToggle({ label, left, right, active, onLeft, onRight }: { label: string; left: string; right: string; active: boolean; onLeft: () => void; onRight: () => void }) {
  return (
    <div className="st-row">
      <span className="st-row-label">{label}</span>
      <div className="st-toggle">
        <button className={`st-toggle-opt ${active ? 'st-toggle-opt--on' : ''}`} onClick={onLeft}>{left}</button>
        <button className={`st-toggle-opt ${!active ? 'st-toggle-opt--on' : ''}`} onClick={onRight}>{right}</button>
      </div>
    </div>
  )
}

function RowChoice({ label, options, value, onChange }: { label: string; options: number[]; value: number; onChange: (v: number) => void }) {
  return (
    <div className="st-row">
      <span className="st-row-label">{label}</span>
      <div className="st-toggle">
        {options.map((opt) => (
          <button
            key={opt}
            className={`st-toggle-opt ${value === opt ? 'st-toggle-opt--on' : ''}`}
            onClick={() => onChange(opt)}
            aria-pressed={value === opt}
          >
            {opt}m
          </button>
        ))}
      </div>
    </div>
  )
}

function RowArrow({ icon, iconType, label, sub, onClick, danger, accent, noArrow }: {
  icon?: React.ReactNode;
  iconType?: 'accent' | 'success' | 'danger' | 'gold' | 'neutral';
  label: string;
  sub?: string;
  onClick: () => void;
  danger?: boolean;
  accent?: boolean;
  noArrow?: boolean
}) {
  return (
    <button className={`st-row st-row-btn ${danger ? 'st-row--danger' : ''}`} onClick={onClick}>
      {icon && (
        <span className={`st-row-icon st-row-icon--${iconType || 'neutral'}`}>
          {icon}
        </span>
      )}
      <div className="st-row-info">
        <span className={`st-row-label ${danger ? 'st-label--danger' : ''} ${accent ? 'st-label--accent' : ''}`}>{label}</span>
        {sub && <span className="st-row-sub">{sub}</span>}
      </div>
      {!noArrow && <ChevronRight size={15} className="st-row-arrow" />}
    </button>
  )
}

function RowExternalLink({ label, sub, href }: { label: string; sub?: string; href: string }) {
  return (
    <a
      className="st-row st-row-btn"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      <span className="st-row-icon st-row-icon--neutral">
        <ExternalLink size={14} />
      </span>
      <div className="st-row-info">
        <span className="st-row-label">{label}</span>
        {sub && <span className="st-row-sub">{sub}</span>}
      </div>
      <ExternalLink size={13} className="st-row-arrow" />
    </a>
  )
}

// ==================== Modal Components ====================
function PinSetupModal({ language, onClose, onSave }: { language: Language; onClose: () => void; onSave: (pin: string) => Promise<void> }) {
  const t = translations[language]
  const [pin, setPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [step, setStep] = useState(0)
  const [error, setError] = useState('')
  const [showPin, setShowPin] = useState(false)
  const [saving, setSaving] = useState(false)

  const handleNext = () => {
    if (!validPin(pin)) {
      setError(t.pinErrorShort)
      return
    }
    setError('')
    setStep(1)
  }

  const handleSave = async () => {
    if (saving) return
    if (pin !== confirmPin) {
      setError(t.pinErrorMismatch)
      return
    }
    setSaving(true)
    try { await onSave(pin) } catch {
      setError(language === 'bn' ? 'এই ডিভাইসে নিরাপদ PIN সংরক্ষণ করা যায়নি।' : 'Could not save a secure PIN on this device.')
    } finally { setSaving(false) }
  }

  return (
    <div className="mo-backdrop" onClick={() => { if (!saving) onClose() }}>
      <div className="mo-sheet" role="dialog" aria-modal="true" aria-label={t.pinSetupTitle} onClick={e => e.stopPropagation()}>
        <div className="mo-notch" />
        <div className="mo-head">
          <span className="mo-title">{step === 0 ? t.pinSetupTitle : t.pinConfirm}</span>
          <button className="mo-close" data-back-dismiss aria-label={t.cancel} disabled={saving} onClick={onClose}><X size={16} /></button>
        </div>
        <div className="st-pin-wrap">
          <p className="st-pin-hint">{step === 0 ? t.pinEnter : t.pinConfirm}</p>
          <div className="st-pin-input-row">
            <input
              className="mo-inp"
              type={showPin ? 'text' : 'password'}
              inputMode="numeric"
              aria-label={step === 0 ? t.pinEnter : t.pinConfirm}
              autoComplete="new-password"
              disabled={saving}
              maxLength={6}
              placeholder="••••"
              value={step === 0 ? pin : confirmPin}
              onChange={e => {
                const digits = normalizePin(e.target.value)
                step === 0 ? setPin(digits) : setConfirmPin(digits)
                setError('')
              }}
              autoFocus
            />
            <button className="st-eye" onClick={() => setShowPin(!showPin)} aria-label="Toggle PIN visibility">
              {showPin ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          {error && <p className="st-error">{error}</p>}
          <button
            className="mo-submit mo-submit--neu"
            disabled={saving}
            onClick={step === 0 ? handleNext : handleSave}
          >
            {step === 0 ? t.pinNext : t.pinSave}
          </button>
        </div>
      </div>
    </div>
  )
}

function PinDisableModal({ language, pinHash, onClose, onConfirm }: { language: Language; pinHash?: string; onClose: () => void; onConfirm: () => void }) {
  const t = translations[language]
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [showPin, setShowPin] = useState(false)
  const [checking, setChecking] = useState(false)

  const handleConfirm = async () => {
    if (checking) return
    setChecking(true)
    try {
      const result = await checkPinAttempt(pin, pinHash)
      if (result === 'ok' && useSettingsStore.getState().pinHash === pinHash) onConfirm()
      else if (result === 'wait') {
        const secs = Math.ceil((pinRetryUntil() - Date.now()) / 1000)
        setError(language === 'bn' ? `${secs} সেকেন্ড পরে চেষ্টা করুন।` : `Try again in ${secs} seconds.`)
      } else setError(t.pinErrorWrong)
    } catch { setError(language === 'bn' ? 'PIN যাচাই করা যায়নি।' : 'PIN verification is unavailable.') }
    finally { setChecking(false) }
  }

  return (
    <div className="mo-backdrop" onClick={() => { if (!checking) onClose() }}>
      <div className="mo-sheet" role="dialog" aria-modal="true" aria-label={t.pinDisableTitle} onClick={e => e.stopPropagation()}>
        <div className="mo-notch" />
        <div className="mo-head">
          <span className="mo-title">{t.pinDisableTitle}</span>
          <button className="mo-close" data-back-dismiss aria-label={t.cancel} disabled={checking} onClick={onClose}><X size={16} /></button>
        </div>
        <div className="st-pin-wrap">
          <p className="st-pin-hint">{t.pinDisableConfirm}</p>
          <div className="st-pin-input-row">
            <input
              className="mo-inp"
              type={showPin ? 'text' : 'password'}
              inputMode={isLegacyPinHash(pinHash) ? 'text' : 'numeric'}
              aria-label={t.pinDisableConfirm}
              autoComplete="current-password"
              maxLength={6}
              placeholder="••••"
              value={pin}
              onChange={e => { setPin(e.target.value); setError('') }}
              autoFocus
            />
            <button className="st-eye" onClick={() => setShowPin(!showPin)} aria-label="Toggle PIN visibility">
              {showPin ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          {error && <p className="st-error">{error}</p>}
          <button className="mo-submit mo-submit--exp" disabled={checking || !pin} onClick={handleConfirm}>
            {t.pinDisableBtn}
          </button>
        </div>
      </div>
    </div>
  )
}

function ConfirmModal({ language, title, body, confirmLabel, confirmClass, onConfirm, onClose, icon, danger }: {
  language: Language; title: string; body: string; confirmLabel: string; confirmClass?: string; onConfirm: () => void; onClose: () => void; icon: React.ReactNode; danger?: boolean
}) {
  return (
    <div className="mo-backdrop" onClick={onClose}>
      <div className="mo-sheet" onClick={e => e.stopPropagation()}>
        <div className="mo-notch" />
        <div className="mo-head">
          <span className="mo-title">{title}</span>
          <button className="mo-close" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="st-confirm-body">
          <div className={`st-confirm-icon ${danger ? 'st-confirm-icon--danger' : 'st-confirm-icon--gold'}`}>
            {icon}
          </div>
          <p className="st-confirm-text">{body}</p>
        </div>
        <button className={`mo-submit ${confirmClass || 'mo-submit--neu'}`} onClick={onConfirm}>
          {confirmLabel}
        </button>
        <button className="mo-submit mo-submit--cancel" onClick={onClose} style={{ marginTop: 8 }}>
          {translations[language].cancel}
        </button>
      </div>
    </div>
  )
}

function ExportCsvModal({ language, onClose, onExportTasks, onExportMoney }: {
  language: Language; onClose: () => void; onExportTasks: () => void; onExportMoney: () => void
}) {
  const t = translations[language]
  return (
    <div className="mo-backdrop" onClick={onClose}>
      <div className="mo-sheet" onClick={e => e.stopPropagation()}>
        <div className="mo-notch" />
        <div className="mo-head">
          <span className="mo-title">{t.exportTitle}</span>
          <button className="mo-close" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="st-export-body">
          <button className="st-export-btn" onClick={onExportTasks}>
            <FileSpreadsheet size={18} className="st-export-btn-icon" />
            {t.exportTasks}
          </button>
          <button className="st-export-btn" onClick={onExportMoney}>
            <FileSpreadsheet size={18} className="st-export-btn-icon" />
            {t.exportMoney}
          </button>
        </div>
      </div>
    </div>
  )
}
