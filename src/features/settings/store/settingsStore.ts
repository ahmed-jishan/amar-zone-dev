// features/settings/store/settingsStore.ts
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

export type Theme = 'light' | 'dark' | 'system'
export type Language = 'bn' | 'en'

export interface AppSettings {
  theme: Theme
  language: Language
  currency: 'BDT' | 'USD'
  currency_symbol: string
  pinEnabled: boolean
  pinHash?: string
  biometricLockEnabled: boolean
  onboardingComplete: boolean
  notificationsEnabled: boolean
  calculatorEnabled: boolean
  voiceEnabled: boolean
  notificationCategories: {
    tasks: boolean
    money: boolean
    prayer: boolean
  }
  quietHoursEnabled: boolean
  quietHoursStart: string
  quietHoursEnd: string
  autoLockEnabled: boolean
  autoLockMinutes: number
  gdriveConnected: boolean
  gdriveEmail?: string
  gdriveUserName?: string
  gdriveUserPicture?: string
  lastSyncAt?: string
  lastVerifiedBackupAt?: string
  syncEnabled: boolean
  syncPassword?: string
  autoSync: boolean
  wifiOnlySync: boolean
}

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  language: 'bn',
  currency: 'BDT',
  currency_symbol: '৳',
  pinEnabled: false,
  biometricLockEnabled: false,
  onboardingComplete: true,
  notificationsEnabled: true,
  calculatorEnabled: false,
  voiceEnabled: false,
  notificationCategories: {
    tasks: true,
    money: true,
    prayer: true,
  },
  quietHoursEnabled: false,
  quietHoursStart: '22:00',
  quietHoursEnd: '07:00',
  autoLockEnabled: false,
  autoLockMinutes: 10,
  gdriveConnected: false,
  syncEnabled: false,
  autoSync: false,
  wifiOnlySync: false,
}

// Helper to apply theme to document root
function applyThemeToDOM(theme: Theme) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return

  const root = document.documentElement
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
  const isDark = theme === 'dark' || (theme === 'system' && prefersDark)
  if (isDark) {
    root.classList.add('dark')
  } else {
    root.classList.remove('dark')
  }
}

interface SettingsStore extends AppSettings {
  update: (patch: Partial<AppSettings>) => void
  toggleTheme: () => void
  setGDriveConnected: (profile: { email?: string; name?: string; picture?: string }) => void
  disconnectGDrive: () => void
  setLastSync: (date?: string) => void
  setAutoSync: (enabled: boolean) => void
  _hydrated: boolean
}

export const useSettingsStore = create<SettingsStore>()(
  persist<SettingsStore, [], [], Partial<AppSettings>>(
    (set, get) => ({
      ...DEFAULT_SETTINGS,
      _hydrated: false,
      update: (patch) => {
        set(patch)
        if (patch.theme !== undefined) {
          applyThemeToDOM(patch.theme)
        }
      },
      toggleTheme: () => {
        const current = get().theme
        const next: Theme = current === 'light' ? 'dark' : current === 'dark' ? 'system' : 'light'
        set({ theme: next })
        applyThemeToDOM(next)
      },
      setGDriveConnected: (profile) => {
        set({
          gdriveConnected: true,
          syncEnabled: true,
          lastSyncAt: profile.email && profile.email === get().gdriveEmail ? get().lastSyncAt : undefined,
          lastVerifiedBackupAt: profile.email && profile.email === get().gdriveEmail ? get().lastVerifiedBackupAt : undefined,
          gdriveEmail: profile.email,
          gdriveUserName: profile.name,
          gdriveUserPicture: profile.picture,
        })
      },
      disconnectGDrive: () => {
        set({
          gdriveConnected: false,
          syncEnabled: false,
          autoSync: false,
          gdriveEmail: undefined,
          gdriveUserName: undefined,
          gdriveUserPicture: undefined,
          lastSyncAt: undefined,
          lastVerifiedBackupAt: undefined,
          syncPassword: undefined,
        })
      },
      setLastSync: (date) => set({ lastSyncAt: date ?? new Date().toISOString() }),
      setAutoSync: (enabled) => set({ autoSync: enabled, syncEnabled: enabled || get().syncEnabled }),
    }),
    {
      name: 'selfsync-settings',
      version: 1,
      storage: createJSONStorage(() => {
        const storage = localStorage
        return {
          getItem(key) {
            const raw = storage.getItem(key)
            if (raw !== null) {
              const state = JSON.parse(raw)?.state
              if (!state || typeof state !== 'object' || Array.isArray(state) ||
                  (state.pinEnabled !== undefined && typeof state.pinEnabled !== 'boolean')) {
                throw new Error('Unreadable app lock settings')
              }
            }
            return raw
          },
          setItem: (key, value) => storage.setItem(key, value),
          removeItem: key => storage.removeItem(key),
        }
      }),
      migrate: (saved, version) => {
        if (version !== 0) throw new Error('This settings version requires a newer SelfSync app.')
        const next = { ...saved as Partial<AppSettings> }
        delete next.syncPassword
        delete next.lastSyncAt // Old "synced" timestamps were not verified by readback.
        delete next.lastVerifiedBackupAt
        return next
      },
      partialize: ({ _hydrated, syncPassword, update, toggleTheme, setGDriveConnected, disconnectGDrive, setLastSync, setAutoSync, ...data }) => data,
      merge(saved, current) {
        const allowed = { ...current } as SettingsStore
        const source = saved as Partial<AppSettings> | undefined
        for (const key of [...Object.keys(DEFAULT_SETTINGS), 'pinHash', 'lastSyncAt', 'lastVerifiedBackupAt', 'gdriveEmail', 'gdriveUserName', 'gdriveUserPicture']) {
          if (source && Object.prototype.hasOwnProperty.call(source, key)) Object.assign(allowed, { [key]: source[key as keyof AppSettings] })
        }
        const categories = allowed.notificationCategories as (AppSettings['notificationCategories'] & { namaz?: boolean }) | null
        allowed.notificationCategories = {
          tasks: categories?.tasks !== false,
          money: categories?.money !== false,
          prayer: (categories?.prayer ?? categories?.namaz) !== false,
        }
        allowed.language = allowed.language === 'en' ? 'en' : 'bn'
        // OAuth grants live only in memory; remembered profile information is not a session.
        return { ...allowed, syncEnabled: current._hydrated && current.syncEnabled, gdriveConnected: current._hydrated && current.gdriveConnected, autoSync: false, wifiOnlySync: false }
      },
      onRehydrateStorage: () => (state) => {
        if (state) {
          applyThemeToDOM(state.theme)
          state._hydrated = true
        }
      },
    }
  )
)

export function saveAppLock(patch: Pick<AppSettings, 'pinEnabled' | 'pinHash' | 'biometricLockEnabled' | 'autoLockEnabled'>) {
  const state = useSettingsStore.getState()
  const options = useSettingsStore.persist.getOptions()
  if (!state._hydrated || !options.partialize) throw new Error('Lock storage is unavailable.')
  // Zustand normally changes memory before a storage write. Do not claim a PIN was
  // enrolled or removed if the durable write failed (for example, a full WebView store).
  localStorage.setItem(options.name!, JSON.stringify({ state: options.partialize({ ...state, ...patch }), version: options.version }))
  state.update(patch)
}
