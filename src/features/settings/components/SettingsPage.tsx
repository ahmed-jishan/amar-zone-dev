'use client'
// src/app/(tabs)/settings/page.tsx
import { todayISO } from '@/lib/utils/helpers'

import { useEffect, useMemo, useState, useRef, type KeyboardEvent } from 'react'
import dynamic from 'next/dynamic'
import Image from 'next/image'
import Link from 'next/link'
import {
  Sun, Moon, Monitor, Globe, Lock, Download,
  Trash2, ChevronDown, Check, Shield,
  Info, Palette, Bell, Eye, EyeOff, X, ExternalLink,
  Smartphone, Clock, ShieldCheck, ShieldAlert, HardDrive,
  DownloadCloud, UploadCloud, FileSpreadsheet, Key, Share2,
  Search, ChevronRight, ArrowDownRight, Heart, Cloud, Mail, type LucideIcon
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
    settings: 'সেটিংস',
    controlCenter: 'নিয়ন্ত্রণ কেন্দ্র',
    controlSub: 'এই ডিভাইসে SelfSync-এর চেহারা, অ্যালার্ট ও ডেটা নিয়ন্ত্রণ করুন।',
    directory: 'সেটিংসের বিভাগ',
    searchSettings: 'সেটিংস খুঁজুন',
    searchPlaceholder: 'সেটিংস খুঁজুন...',
    clearSearch: 'খোঁজ মুছুন',
    searchResults: 'মিলে যাওয়া বিভাগ',
    noResults: 'কোনো সেটিংস মেলেনি।',
    pinOn: 'PIN চালু',
    pinOff: 'PIN বন্ধ',
    alertsPreferenceOn: 'অ্যাপের পছন্দ: চালু',
    alertsPreferenceOff: 'অ্যাপের পছন্দ: বন্ধ',
    mailbox: 'মেইলবক্স ও মেইল পরিষ্কার',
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
    calculatorToggle: 'ফ্লোটিং ক্যালকুলেটর',
    calculatorSub: 'অ্যাপের সব ট্যাবে ভাসমান ক্যালকুলেটর বাটন দেখাবে',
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
    autoLockDelay: 'লক হতে সময়',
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
    secNotifications: 'আপনার সতর্কতা ও রিমাইন্ডার নিয়ন্ত্রণ করুন',
    secSecurity: 'PIN ও বায়োমেট্রিক দিয়ে অ্যাপ সুরক্ষিত করুন',
    secData: 'ব্যাকআপ, রিস্টোর ও ডেটা এক্সপোর্ট',
    secAbout: 'অ্যাপ সংক্রান্ত তথ্য',
    healthDesc: 'এই ডিভাইসে শেষ যাচাইয়ের তথ্য',
    dataHealth: 'ডেটা হেল্থ',
    drive: 'ড্রাইভ ব্যাকআপ',
    driveDesc: 'স্বয়ংক্রিয় ব্যাকআপ ও তথ্য ফেরানো',
  },
  en: {
    settings: 'Settings',
    controlCenter: 'Control Center',
    controlSub: 'Manage SelfSync’s appearance, alerts, and data on this device.',
    directory: 'Settings sections',
    searchSettings: 'Search settings',
    searchPlaceholder: 'Search settings...',
    clearSearch: 'Clear search',
    searchResults: 'Matching sections',
    noResults: 'No matching settings.',
    pinOn: 'PIN on',
    pinOff: 'PIN off',
    alertsPreferenceOn: 'App preference: on',
    alertsPreferenceOff: 'App preference: off',
    mailbox: 'Mailbox & cleanup',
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
    calculatorToggle: 'Floating calculator',
    calculatorSub: 'Show a movable calculator shortcut on all app tabs',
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
    autoLockDelay: 'Lock delay',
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
    secNotifications: 'Manage your alerts & reminders',
    secSecurity: 'Secure your app with PIN & biometric',
    secData: 'Backup, restore & export your data',
    secAbout: 'App information & privacy',
    healthDesc: 'Verification history on this device',
    dataHealth: 'Data Health',
    drive: 'Drive backups',
    driveDesc: 'Automatic backup and restore',
  }
}

// ==================== Section Definitions ====================
type SettingsLabels = typeof translations.en

interface SectionDef {
  icon: LucideIcon
  titleKey: keyof SettingsLabels
  descKey?: keyof SettingsLabels
  keywords: string
}

const sectionDefs = {
  theme: { icon: Palette, titleKey: 'theme', keywords: 'appearance color dark light system mode চেহারা রং ডার্ক লাইট সিস্টেম মোড আলো অন্ধকার' },
  lang: { icon: Globe, titleKey: 'langCurrency', keywords: 'locale bangla bengali english bdt usd taka dollar বাংলা ইংরেজি টাকা ডলার' },
  calculator: { icon: Smartphone, titleKey: 'calculatorToggle', keywords: 'tools calculate floating shortcut হিসাব ক্যালকুলেটর ভাসমান' },
  notifications: { icon: Bell, titleKey: 'notifications', descKey: 'secNotifications', keywords: 'permission app alerts task money prayer namaz reminders quiet hours do not disturb অনুমতি অ্যালার্ট এলার্ট টাস্ক মানি নামাজ প্রার্থনা রিমাইন্ডার কুইয়েট আওয়ার্স নীরব' },
  security: { icon: Shield, titleKey: 'security', descKey: 'secSecurity', keywords: 'pin passcode password lock device authentication biometric fingerprint auto lock পিন পাসওয়ার্ড লক ফোন বায়োমেট্রিক আঙুলের ছাপ সুরক্ষা' },
  health: { icon: Heart, titleKey: 'dataHealth', descKey: 'healthDesc', keywords: 'verified check history backup restore health data ডেটা স্বাস্থ্য যাচাই ইতিহাস ব্যাকআপ রিস্টোর' },
  cloud: { icon: Cloud, titleKey: 'drive', descKey: 'driveDesc', keywords: 'google gdrive cloud sync connect backup history গুগল ক্লাউড সিংক সিঙ্ক সংযোগ ব্যাকআপ তালিকা' },
  data: { icon: Download, titleKey: 'dataManage', descKey: 'secData', keywords: 'file backup restore import export csv json quick transfer qr erase delete reset recovery local ফাইল ডাটা তথ্য ব্যাকআপ রিস্টোর আমদানি রপ্তানি কুইক ট্রান্সফার কিউআর স্থানান্তর মুছুন পুনরুদ্ধার' },
  about: { icon: Info, titleKey: 'about', descKey: 'secAbout', keywords: 'privacy policy version storage size local selfsync প্রাইভেসি গোপনীয়তা নীতি সংস্করণ স্টোরেজ স্থানীয়' },
} satisfies Record<string, SectionDef>

type SectionId = keyof typeof sectionDefs
const sectionIds = Object.keys(sectionDefs) as SectionId[]
const sectionSearchIndex = sectionIds.map(id => {
  const { titleKey, descKey, keywords }: SectionDef = sectionDefs[id]
  const titles = [translations.en[titleKey], translations.bn[titleKey]].map(title => title.normalize('NFC').toLowerCase())
  const descriptions = descKey ? [translations.en[descKey], translations.bn[descKey]] : []
  return { id, titles, text: [...titles, ...descriptions, keywords].join(' ').normalize('NFC').toLowerCase() }
})

// ==================== Helpers ====================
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
  const themeLabels = { light: t.themeLight, dark: t.themeDark, system: t.themeSystem }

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
  const [collapsedSections, setCollapsedSections] = useState(() => new Set<SectionId>())
  const sectionToFocus = useRef<SectionId | null>(null)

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
      // Erasing this phone must not touch the copies in Drive, or keep sending to them.
      await (await import('@/lib/sync/auto-backup')).autoBackup.turnOff()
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

  const toggleSection = (id: SectionId) => {
    setCollapsedSections(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const openSection = (id: SectionId) => {
    sectionToFocus.current = id
    setCollapsedSections(prev => {
      const next = new Set(prev)
      next.delete(id)
      return next
    })
  }

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('section') === 'cloud') openSection('cloud')
  }, [])

  useEffect(() => {
    const id = sectionToFocus.current
    if (!id) return
    sectionToFocus.current = null
    const heading = document.getElementById(`st-head-${id}`)
    if (!heading) return
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    heading.focus({ preventScroll: true })
    heading.scrollIntoView({ behavior: reduceMotion ? 'instant' : 'smooth', block: 'start', inline: 'nearest' })
  }, [collapsedSections])

  return (
    <div className="st-root" lang={language}>
      <div className="st-body">
        <ControlCenter
          t={t}
          summaries={{
            theme: themeLabels[theme],
            lang: `${language === 'bn' ? t.bnLabel : t.enLabel} · ${currency}`,
            notifications: notificationsEnabled ? t.alertsPreferenceOn : t.alertsPreferenceOff,
            security: pinEnabled ? t.pinOn : t.pinOff,
          }}
          onSelect={openSection}
        />

        {/* Theme */}
        <Section
          id="theme"
          t={t}
          collapsed={collapsedSections.has('theme')}
          onToggle={toggleSection}
        >
          <div className="st-theme-grid">
            {[
              { val: 'light' as Theme, icon: Sun },
              { val: 'dark' as Theme, icon: Moon },
              { val: 'system' as Theme, icon: Monitor },
            ].map(({ val, icon: Icon }) => (
              <button
                key={val}
                type="button"
                className="st-theme-btn"
                aria-pressed={theme === val}
                onClick={() => update({ theme: val })}
              >
                <Icon size={21} aria-hidden="true" />
                <span className="st-theme-label">{themeLabels[val]}</span>
                {theme === val && <Check className="st-theme-check" size={14} aria-hidden="true" />}
              </button>
            ))}
          </div>
        </Section>

        {/* Language & Currency */}
        <Section
          id="lang"
          t={t}
          collapsed={collapsedSections.has('lang')}
          onToggle={toggleSection}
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

        {/* Calculator */}
        <Section id="calculator" t={t} collapsed={collapsedSections.has('calculator')} onToggle={toggleSection}>
          <RowSwitch icon={<Smartphone size={14} />} iconType="neutral" label={t.calculatorToggle}
            sub={t.calculatorSub} value={calculatorEnabled} onChange={v => update({ calculatorEnabled: v })} />
        </Section>

        {/* Notifications */}
        <Section
          id="notifications"
          t={t}
          collapsed={collapsedSections.has('notifications')}
          onToggle={toggleSection}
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
              <label className="st-time-field">
                <span className="st-time-label">{t.quietStart}</span>
                <input
                  className="st-time-input"
                  type="time"
                  value={quietHoursStart}
                  onChange={(e) => update({ quietHoursStart: e.target.value })}
                />
              </label>
              <label className="st-time-field">
                <span className="st-time-label">{t.quietEnd}</span>
                <input
                  className="st-time-input"
                  type="time"
                  value={quietHoursEnd}
                  onChange={(e) => update({ quietHoursEnd: e.target.value })}
                />
              </label>
            </div>
          )}
        </Section>

        {/* Security */}
        <Section
          id="security"
          t={t}
          collapsed={collapsedSections.has('security')}
          onToggle={toggleSection}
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
              label={t.autoLockDelay}
              options={[5, 10, 15, 30]}
              value={autoLockMinutes}
              onChange={(value) => update({ autoLockMinutes: value })}
            />
          )}
        </Section>

        <Section
          id="health"
          t={t}
          collapsed={collapsedSections.has('health')}
          onToggle={toggleSection}
        >
          <dl className="st-health-list">
            <div>
              <dt>{language === 'bn' ? 'সর্বশেষ যাচাইকৃত Drive ব্যাকআপ' : 'Last verified Drive backup'}</dt>
              <dd>
                {lastDriveBackup && Number.isFinite(Date.parse(lastDriveBackup)) ? new Date(lastDriveBackup).toLocaleString() : language === 'bn' ? 'যাচাইয়ের রেকর্ড নেই' : 'No verified backup recorded'}
              </dd>
            </div>
            <div>
              <dt>{language === 'bn' ? 'সর্বশেষ যাচাইকৃত ফাইল রিস্টোর' : 'Last verified file restore'}</dt>
              <dd>
                {fileRestoredAt && Number.isFinite(Date.parse(fileRestoredAt)) ? new Date(fileRestoredAt).toLocaleString() : language === 'bn' ? 'যাচাইয়ের রেকর্ড নেই' : 'No verified restore recorded'}
              </dd>
            </div>
          </dl>
        </Section>

        {/* Cloud & Sync */}
        <Section
          id="cloud"
          t={t}
          collapsed={collapsedSections.has('cloud')}
          onToggle={toggleSection}
        >
          <CloudSyncCard />
        </Section>

        {/* Data Management */}
        <Section
          id="data"
          t={t}
          collapsed={collapsedSections.has('data')}
          onToggle={toggleSection}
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
          t={t}
          collapsed={collapsedSections.has('about')}
          onToggle={toggleSection}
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
                <HardDrive size={15} aria-hidden="true" />
                {t.storageUsed}
              </div>
              <div className="st-storage-ring-value">{storageSize ?? (language === 'bn' ? 'অজানা' : 'Not available')}</div>
              <div className="st-storage-breakdown">
                <span className="st-storage-tag">
                  <span className="st-storage-tag-dot" aria-hidden="true" />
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

      {toast && <div className="st-toast" role="status">{toast}</div>}
    </div>
  )
}

// ==================== Sub-components ====================
function ControlCenter({ t, summaries, onSelect }: {
  t: SettingsLabels;
  summaries: Partial<Record<SectionId, string>>;
  onSelect: (id: SectionId) => void;
}) {
  const [query, setQuery] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const resultList = useRef<HTMLUListElement>(null)
  const term = query.normalize('NFC').trim().toLowerCase()
  const words = term.split(/\s+/)
  const results = term ? sectionSearchIndex
    .filter(({ text }) => words.every(word => text.includes(word)))
    .sort((a, b) => Number(b.titles.some(title => title.includes(term))) - Number(a.titles.some(title => title.includes(term))))
    : []

  const clear = () => {
    setQuery('')
    input.current?.focus()
  }

  const select = (id: SectionId) => {
    setQuery('')
    onSelect(id)
  }

  const handleSearchKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!query || event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      clear()
      return
    }
    const onInput = event.target === input.current
    if (onInput && event.key === 'Enter' && results[0]) {
      event.preventDefault()
      select(results[0].id)
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const buttons = Array.from(resultList.current?.querySelectorAll('button') ?? [])
    const index = buttons.findIndex(button => button === event.target)
    if (!buttons.length || (!onInput && index < 0)) return
    event.preventDefault()
    const down = event.key === 'ArrowDown'
    const next = onInput ? buttons[down ? 0 : buttons.length - 1] : buttons[index + (down ? 1 : -1)]
    const target = next ?? input.current
    target?.focus()
  }

  return (
    <div className="st-control-center">
      <div className="st-control-intro">
        <div className="st-control-copy">
          <p className="st-control-kicker">{t.settings}</p>
          <h1>{t.controlCenter}</h1>
          <p className="st-control-sub">{t.controlSub}</p>
        </div>
        <svg className="st-control-trace" viewBox="0 0 128 64" fill="none" aria-hidden="true">
          <path d="M9 26 97 7l22 11v18L31 55 9 44V26Z" fill="currentColor" fillOpacity=".12" stroke="currentColor" />
          <path d="M9 26l22 11 88-19M31 37v18M9 50l22 11 88-19M47 26l29-6m8-2 13-3M45 44l29-6m11-3 22-5" stroke="currentColor" strokeLinecap="round" />
          <path d="M18 33v8m5-6v8" stroke="currentColor" strokeLinecap="round" />
        </svg>
      </div>

      <div className="st-search" role="search" aria-label={t.searchSettings} onKeyDown={handleSearchKeys}>
        <div className="st-search-field">
          <Search size={18} className="st-search-icon" aria-hidden="true" />
          <input
            ref={input}
            id="st-search"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            aria-label={t.searchSettings}
            aria-controls={results.length ? 'st-search-results' : undefined}
            placeholder={t.searchPlaceholder}
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
          {query && (
            <button type="button" className="st-search-clear" aria-label={t.clearSearch} onClick={clear}>
              <X size={18} aria-hidden="true" />
            </button>
          )}
        </div>
        <p role="status" className={term && !results.length ? 'st-search-empty' : 'sr-only'}>
          {term && (results.length ? `${t.searchResults}: ${results.length}` : t.noResults)}
        </p>
        {results.length > 0 && (
          <ul id="st-search-results" className="st-search-results" aria-label={t.searchResults} ref={resultList}>
            {results.map(({ id }) => {
              const { icon: Icon, titleKey }: SectionDef = sectionDefs[id]
              return (
                <li key={id}>
                  <button type="button" className="st-search-result" aria-controls={`st-section-${id}`} onClick={() => select(id)}>
                    <Icon size={18} aria-hidden="true" />
                    <span>{t[titleKey]}</span>
                    <ArrowDownRight size={15} aria-hidden="true" />
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {!term && (
        <nav className="st-directory" aria-labelledby="st-directory-title">
          <h2 id="st-directory-title">{t.directory}</h2>
          <ul className="st-directory-list">
            {sectionIds.map(id => {
              const { icon: Icon, titleKey }: SectionDef = sectionDefs[id]
              return (
                <li key={id}>
                  <button type="button" className="st-directory-item" aria-controls={`st-section-${id}`} onClick={() => select(id)}>
                    <Icon size={18} aria-hidden="true" />
                    <span>
                      <span className="st-directory-label">{t[titleKey]}</span>
                      {summaries[id] && <span className="st-directory-summary">{summaries[id]}</span>}
                    </span>
                  </button>
                </li>
              )
            })}
            <li>
              <Link className="st-directory-item" href="/mail/" prefetch={false} scroll={false}>
                <Mail size={18} aria-hidden="true" />
                <span className="st-directory-label">{t.mailbox}</span>
              </Link>
            </li>
          </ul>
        </nav>
      )}
    </div>
  )
}

function Section({ id, t, children, collapsed, onToggle }: {
  id: SectionId;
  t: SettingsLabels;
  children: React.ReactNode;
  collapsed: boolean;
  onToggle: (id: SectionId) => void;
}) {
  const { icon: Icon, titleKey, descKey }: SectionDef = sectionDefs[id]
  return (
    <section className="st-section" id={`st-section-${id}`}>
      <h2 className="st-section-heading">
        <button
          id={`st-head-${id}`}
          type="button"
          aria-expanded={!collapsed}
          aria-controls={`st-body-${id}`}
          aria-labelledby={`st-title-${id}`}
          aria-describedby={descKey ? `st-desc-${id}` : undefined}
          className="st-section-head"
          onClick={() => onToggle(id)}
        >
          <span className="st-section-icon" aria-hidden="true"><Icon size={17} /></span>
          <span className="st-section-title-group">
            <span className="st-section-title" id={`st-title-${id}`}>{t[titleKey]}</span>
            {descKey && <span className="st-section-desc" id={`st-desc-${id}`}>{t[descKey]}</span>}
          </span>
          <ChevronDown className="st-section-chevron" size={17} aria-hidden="true" />
        </button>
      </h2>
      <div id={`st-body-${id}`} className="st-section-body" hidden={collapsed}>
        {children}
      </div>
    </section>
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
        <span className={`st-row-icon st-row-icon--${iconType || 'neutral'}`} aria-hidden="true">
          {icon}
        </span>
      )}
      <div className="st-row-info">
        <span className="st-row-label">{label}</span>
        {sub && <span className="st-row-sub">{sub}</span>}
      </div>
      <button type="button" role="switch" aria-checked={value} className="st-switch" onClick={() => onChange(!value)} aria-label={label}>
        <span className="st-switch-thumb" aria-hidden="true" />
      </button>
    </div>
  )
}

function RowToggle({ label, left, right, active, onLeft, onRight }: { label: string; left: string; right: string; active: boolean; onLeft: () => void; onRight: () => void }) {
  return (
    <div className="st-row st-row--choice">
      <span className="st-row-label">{label}</span>
      <div className="st-toggle" role="group" aria-label={label}>
        <button type="button" className="st-toggle-opt" aria-pressed={active} onClick={onLeft}>{left}</button>
        <button type="button" className="st-toggle-opt" aria-pressed={!active} onClick={onRight}>{right}</button>
      </div>
    </div>
  )
}

function RowChoice({ label, options, value, onChange }: { label: string; options: number[]; value: number; onChange: (v: number) => void }) {
  return (
    <div className="st-row st-row--choice">
      <span className="st-row-label">{label}</span>
      <div className="st-toggle" role="group" aria-label={label}>
        {options.map((opt) => (
          <button
            key={opt}
            type="button"
            className="st-toggle-opt"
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
    <button type="button" className={`st-row st-row-btn ${danger ? 'st-row--danger' : ''}`} onClick={onClick}>
      {icon && (
        <span className={`st-row-icon st-row-icon--${iconType || 'neutral'}`} aria-hidden="true">
          {icon}
        </span>
      )}
      <div className="st-row-info">
        <span className={`st-row-label ${danger ? 'st-label--danger' : ''} ${accent ? 'st-label--accent' : ''}`}>{label}</span>
        {sub && <span className="st-row-sub">{sub}</span>}
      </div>
      {!noArrow && <ChevronRight size={15} className="st-row-arrow" aria-hidden="true" />}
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
      <span className="st-row-icon st-row-icon--neutral" aria-hidden="true">
        <ExternalLink size={14} />
      </span>
      <div className="st-row-info">
        <span className="st-row-label">{label}</span>
        {sub && <span className="st-row-sub">{sub}</span>}
      </div>
      <ExternalLink size={13} className="st-row-arrow" aria-hidden="true" />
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
