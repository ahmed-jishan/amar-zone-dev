import type { Task, SortMode, ViewMode } from '@/app/(tabs)/tasks/types'
import type { Transaction, Loan, MonthlyBudget, SavingsGoal, Wallet, Subscription, FinancialInsight, CategoryLimit, RecurringTemplate, Asset, NetWorthSnapshot, PrayerRecord, NamazSettings } from '@/lib/types'
import type { AppSettings } from '@/features/settings/store/settingsStore'
import type { LifeMode, QuranReciter, PrayerTimePreferences } from '@/features/namaz/store/prefsStore'
import type { DailyPrayerLog, Madhab, PrayerLocation } from '@/features/namaz/types/prayer.types'
import type { Note } from '@/features/notes/types'
import type { BMIRecord } from '@/features/health/types'
import type { ZakatInputs } from '@/features/zakat/types'
import { NAMAZ_STORAGE_KEYS } from '@/features/namaz/constants/storageKeys'

// 2.3 adds the shopping list and calculator sections; an older app refuses the file instead of dropping them.
export const BACKUP_SCHEMA_VERSION = '2.3.0'
export const READABLE_VERSIONS = ['2.0.0', '2.1.0', '2.2.0', BACKUP_SCHEMA_VERSION] as const
export const BACKUP_SCHEMA_NAME = 'selfsync-backup'
export const BACKUP_STORAGE_KEYS = {
  settings: 'selfsync-settings', tasks: 'selfsync-tasks', money: 'selfsync-money-v2', namaz: 'selfsync-namaz',
  namazPrefs: NAMAZ_STORAGE_KEYS.settings, prayerLogs: NAMAZ_STORAGE_KEYS.prayerLogs, tasbihData: 'tasbihData',
  notes: 'az-notes', health: 'az-health', namazTasbih: NAMAZ_STORAGE_KEYS.tasbih, namazDua: NAMAZ_STORAGE_KEYS.dua,
  namazQuran: NAMAZ_STORAGE_KEYS.quran, namazNotifications: NAMAZ_STORAGE_KEYS.notifications,
  travelCombination: 'travel_combination_pref', zakat: 'az-zakat-prefs',
  market: 'selfsync_market_prefs_v1', calculator: 'selfsync-calculator-v2',
  legacyTransactions: 'money_transactions', legacyLoans: 'money_loans',
} as const
export const BACKUP_META_KEYS = { snapshotPrefix: 'selfsync-snapshot-', lastFileCheck: 'selfsync-last-verified-file-restore', cloudState: 'selfsync-cloud-backup-v1' } as const

export interface BackupEnvelope {
  schema: typeof BACKUP_SCHEMA_NAME
  version: typeof READABLE_VERSIONS[number]
  createdAt: string
  appVersion: string
  checksum: string
  checksumAlgorithm: 'sha256'
  data: BackupPayload
}

export interface BackupMoneyCollection {
  transactions: Transaction[]; loans: Loan[]; budgets: MonthlyBudget[]; savingsGoals: SavingsGoal[]
  wallets: Wallet[]; subscriptions: Subscription[]; insights: FinancialInsight[]; categoryLimits: CategoryLimit[]
  recurringTemplates: RecurringTemplate[]; assets: Asset[]; netWorthHistory: NetWorthSnapshot[]
}
export interface BackupPrefsCollection {
  location?: PrayerLocation; calculationMethod?: number; madhab?: Madhab; remindersEnabled?: boolean
  reminderMinutesBefore?: number; autoDetectLocation?: boolean; ramadanMode?: boolean; travelMode?: boolean
  lifeMode?: LifeMode; azanEnabled?: boolean; quranReciter?: QuranReciter; prayerTimePreferences?: PrayerTimePreferences
  travelCombination?: string
}
export interface BackupNoteCollection { notes: Exclude<Note, { type: 'password' }>[] }
export interface BackupHealthCollection { bmiRecords: BMIRecord[] }
export interface BackupNamazExtrasCollection {
  tasbihData?: { id: string; count: number; target: number }[]
  tasbih?: Record<string, unknown>; duaState?: Record<string, unknown>; quranState?: Record<string, unknown>
  notifications?: { id: string; prayer: string; fireAt: number }[]
}
type PortableSettings = Partial<Pick<AppSettings, 'theme' | 'language' | 'currency' | 'currency_symbol' | 'notificationsEnabled' | 'calculatorEnabled' | 'voiceEnabled' | 'notificationCategories' | 'quietHoursEnabled' | 'quietHoursStart' | 'quietHoursEnd'>>

// Absence is not an empty collection: old and selectively shared files must not clear the other fields.
export interface BackupPayload {
  tasks?: { tasks?: Task[]; sortMode?: SortMode; viewMode?: ViewMode; focusedTask?: Task | null }
  namaz?: { records?: PrayerRecord[]; settings?: Partial<NamazSettings>; logs?: Record<string, DailyPrayerLog> }
  money?: Partial<BackupMoneyCollection> & { legacyTransactions?: Transaction[]; legacyLoans?: Loan[] }
  settings?: { appSettings: PortableSettings }
  prefs?: BackupPrefsCollection
  notes?: BackupNoteCollection
  health?: BackupHealthCollection
  namazExtras?: BackupNamazExtrasCollection
  zakat?: Partial<ZakatInputs>
  market?: { version?: 1; marketId?: string | null; favorites?: string[]; basket?: Record<string, { unit: string; quantity: string; shopPrice: string }> }
  calculator?: { history?: { id: string; expression: string; result: string; timestamp?: number; pinned?: boolean }[]; memory?: number; isScientific?: boolean; isBinary?: boolean }
}
export type BackupModule = keyof BackupPayload
export type ModuleSelection = Partial<Record<BackupModule, boolean>>
export type RestoreStrategy = 'replace' | 'merge' | 'cancel'
export interface RestoreOptions { strategy: RestoreStrategy; selectedModules?: ModuleSelection; beforeCommit?: () => void }
export interface BackupCounts {
  tasks: number; transactions: number; loans: number; budgets: number; savingsGoals: number; wallets: number
  subscriptions: number; insights: number; namazRecords: number; namazDays: number; notes: number
  bmiRecords: number; categoryLimits: number; recurringTemplates: number; assets: number; tasbih: number
}
export interface BackupDifferences {
  newerLocalTransactions: number; newerLocalTasks: number; newerLocalLoans: number; newerLocalSavingsGoals: number
  localAmountBdt: number; backupAmountBdt: number; newerLocalNotes: number; newerLocalBmiRecords: number
}
export interface RestorePreview { backupCreatedAt: string; backupSizeBytes: number; counts: BackupCounts; localCounts: BackupCounts; differences: BackupDifferences }
export interface EmergencySnapshot { version: 2; timestamp: string; keys: string[]; data: Record<string, string | null> }
export interface ValidationError { code: string; message: string; field?: string }
export interface ValidationResult { valid: boolean; version: string | null; errors: ValidationError[]; warnings: string[] }
export interface RestoreResult { success: boolean; restoredKeys: string[]; error?: string; rolledBack: boolean; snapshotKey?: string }
