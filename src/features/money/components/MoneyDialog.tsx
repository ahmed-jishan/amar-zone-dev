'use client'

import { useEffect, useId, useRef, type MouseEvent, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import '../money-dialog.css'

export type MoneyDialogProps = {
  title: string
  subtitle?: string
  kind?: 'sheet' | 'alert'
  initialFocus?: string
  footer?: ReactNode
  children: ReactNode
  onDismiss: () => void
}

function canFocus(element: Element | null): element is HTMLElement {
  return element instanceof HTMLElement && element !== document.body && element.isConnected &&
    !element.matches(':disabled') && !element.closest('[hidden], [inert]') &&
    element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible'
}

function outside(event: MouseEvent<HTMLDialogElement>) {
  if (event.target !== event.currentTarget) return false
  const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect()
  return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom
}

export default function MoneyDialog({ title, subtitle, kind = 'sheet', initialFocus, footer, children, onDismiss }: MoneyDialogProps) {
  const root = useRef<HTMLDialogElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  const backdropPress = useRef(false)
  const id = useId()
  const bn = useSettingsStore(state => state.language === 'bn')

  useEffect(() => {
    const dialog = root.current
    if (!dialog) return
    const opener = document.activeElement
    const route = dialog.closest('.shell-content') ?? dialog.parentElement
    const pathname = window.location.pathname
    const viewport = window.visualViewport
    const measure = () => {
      // Resize for the keyboard without interfering with pinch zoom.
      if (!viewport || viewport.scale !== 1 || !Number.isFinite(viewport.height) || viewport.height <= 0) {
        dialog.style.removeProperty('--mon-visible-height')
        dialog.style.removeProperty('--mon-visible-top')
        dialog.style.removeProperty('--mon-visible-bottom')
        dialog.removeAttribute('data-compact')
        return
      }
      const top = Math.max(0, viewport.offsetTop || 0)
      dialog.style.setProperty('--mon-visible-height', `${viewport.height}px`)
      dialog.style.setProperty('--mon-visible-top', `${top}px`)
      dialog.style.setProperty('--mon-visible-bottom', `${Math.max(0, window.innerHeight - viewport.height - top)}px`)
      dialog.toggleAttribute('data-compact', viewport.height <= 440)
    }

    measure()
    dialog.showModal()
    viewport?.addEventListener('resize', measure)
    viewport?.addEventListener('scroll', measure)
    return () => {
      viewport?.removeEventListener('resize', measure)
      viewport?.removeEventListener('scroll', measure)
      if (dialog.open) dialog.close()
      queueMicrotask(() => {
        if (dialog.open || window.location.pathname !== pathname || !route?.isConnected) return
        const overlay = 'dialog[open], [aria-modal="true"]'
        const activeDialog = document.activeElement?.closest(overlay)
        const hasOverlay = Array.from(document.querySelectorAll(overlay)).some(element => element !== dialog && element.getClientRects().length > 0)
        if (canFocus(opener) && route.contains(opener) && (!hasOverlay || activeDialog?.contains(opener))) {
          opener.focus({ preventScroll: true })
          if (document.activeElement === opener) return
        }
        if (hasOverlay) return
        const fallback = route.querySelector('[data-money-focus]')
        if (canFocus(fallback)) fallback.focus({ preventScroll: true })
      })
    }
  }, [])

  useEffect(() => {
    const dialog = root.current
    if (!dialog?.open) return
    let target: Element | null = null
    try { if (initialFocus) target = dialog.querySelector(initialFocus) } catch { /* Fall back to Close. */ }
    if (canFocus(target)) target.focus()
    if (!target || document.activeElement !== target) close.current?.focus()
  }, [initialFocus])

  return (
    <dialog ref={root} className="mon-dialog" lang={bn ? 'bn' : 'en'} data-kind={kind} role={kind === 'alert' ? 'alertdialog' : undefined}
      aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={subtitle ? `${id}-subtitle` : undefined}
      onCancel={event => { event.preventDefault(); onDismiss() }}
      onPointerDown={event => { backdropPress.current = event.isPrimary && event.button === 0 && outside(event) }}
      onPointerUp={event => { if (!outside(event)) backdropPress.current = false }}
      onPointerCancel={() => { backdropPress.current = false }}
      onClick={event => {
        const dismiss = kind === 'sheet' && event.detail > 0 && backdropPress.current && outside(event)
        backdropPress.current = false
        if (dismiss) onDismiss()
      }}
      onKeyDown={event => {
        if (event.key !== 'Tab' || event.defaultPrevented) return
        const dialog = event.currentTarget
        const controls = Array.from(dialog.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, summary, [tabindex]'))
          .filter(element => element.tabIndex >= 0 && canFocus(element))
        const first = controls[0], last = controls.at(-1)
        if (!first || !last) { event.preventDefault(); return }
        const active = document.activeElement
        if (event.shiftKey && (active === first || active === dialog)) { event.preventDefault(); last.focus() }
        if (!event.shiftKey && active === last) { event.preventDefault(); first.focus() }
      }}>
      <header className="mon-dialog-header">
        <div className="mon-dialog-heading">
          <h2 id={`${id}-title`}>{title}</h2>
          {subtitle && <p id={`${id}-subtitle`}>{subtitle}</p>}
        </div>
        <button ref={close} type="button" className="mon-dialog-close" data-back-dismiss aria-label={bn ? 'বন্ধ করুন' : 'Close'} onClick={onDismiss}>
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <div className="mon-dialog-body">{children}</div>
      {footer && <footer className="mon-dialog-footer">{footer}</footer>}
    </dialog>
  )
}
