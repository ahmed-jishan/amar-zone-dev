import Link from 'next/link'
import type { ComponentProps } from 'react'
import ShellTabRow from '@/components/shared/ShellTabRow'

export const homePanels = {
  dashboard: { en: 'Today', bn: 'আজ' },
  notes: { en: 'Notes', bn: 'নোট' },
  health: { en: 'Health', bn: 'স্বাস্থ্য' },
  zakat: { en: 'Zakat', bn: 'যাকাত' },
}
export type HomeSubTab = keyof typeof homePanels

export function HomePanelLink({ href, children, replace, onClick, ...props }: Omit<ComponentProps<typeof Link>, 'href'> & { href: string }) {
  return <Link {...props} href={href} replace={replace} prefetch={false} scroll={false} onClick={(event) => {
    onClick?.(event)
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    const url = new URL(href, location.href)
    if (url.pathname !== location.pathname) return
    event.preventDefault()
    // Keep already-visited editors mounted; only the URL's selected pane changed.
    if (url.href !== location.href) {
      if (replace) history.replaceState(null, '', url)
      else history.pushState(null, '', url)
    }
  }}>{children}</Link>
}

export default function HomeTabs({ active, path, bn }: { active: HomeSubTab; path: string; bn: boolean }) {
  return (
    <ShellTabRow className="today-tabs" aria-label={bn ? 'আজ ও ব্যক্তিগত সরঞ্জাম' : 'Today and personal tools'}>
      {Object.entries(homePanels).map(([tab, label]) => (
        <HomePanelLink key={tab} href={tab === 'dashboard' ? path : `${path}?panel=${tab}`} aria-current={active === tab ? 'page' : undefined}>
          {label[bn ? 'bn' : 'en']}
        </HomePanelLink>
      ))}
    </ShellTabRow>
  )
}
