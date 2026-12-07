'use client'

import { useLayoutEffect, useRef, type HTMLAttributes } from 'react'

export default function ShellTabRow({ as: Element = 'nav', className, revealSelection, ...props }: HTMLAttributes<HTMLElement> & {
  as?: 'nav' | 'div'; revealSelection?: string
}) {
  const row = useRef<HTMLElement | null>(null)

  useLayoutEffect(() => {
    const bar = row.current
    const scroller = bar?.closest<HTMLElement>('.shell-content')
    if (!bar || !scroller) return

    const measure = () => {
      const bounds = bar.getBoundingClientRect()
      scroller.style.setProperty('--shell-tab-row-height', `${Math.ceil(bounds.height)}px`)
      if (revealSelection && bar.scrollWidth > bar.clientWidth) {
        const selected = bar.querySelector('[aria-pressed="true"]')?.getBoundingClientRect()
        if (selected) bar.scrollLeft += Math.min(0, selected.left - bounds.left) || Math.max(0, selected.right - bounds.right)
      }
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(bar, { box: 'border-box' })
    return () => {
      observer?.disconnect()
      scroller.style.removeProperty('--shell-tab-row-height')
    }
  }, [revealSelection])

  return <Element {...props} className={`shell-tab-row ${className ?? ''}`} ref={node => { row.current = node }} />
}
