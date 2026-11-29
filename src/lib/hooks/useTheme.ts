import { useEffect } from 'react'
import { useSettingsStore } from '@/features/settings/store/settingsStore'

export function useTheme() {
  const theme = useSettingsStore((s) => s.theme)
  const language = useSettingsStore((s) => s.language)
  const hydrated = useSettingsStore((s) => s._hydrated)

  useEffect(() => {
    if (!hydrated) return
    const root = document.documentElement
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark = theme === 'system' ? media.matches : theme !== 'light'
      root.classList.toggle('dark', dark)
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0f0f13' : '#ffffff')
    }
    root.lang = language === 'en' ? 'en' : 'bn'
    apply()
    if (theme !== 'system') return
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [theme, language, hydrated])
}
