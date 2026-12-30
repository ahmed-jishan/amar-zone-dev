'use client'
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

interface ModalProps {
  open: boolean
  onClose: () => void
  title?: string
  children: React.ReactNode
}

export function Modal({ open, onClose, title, children }: ModalProps) {
  const [mounted, setMounted] = useState(false)
  const titleId = useId()
  const sheet = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open || !mounted) return
    const previous = document.body.style.overflow
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    document.body.style.overflow = 'hidden'
    if (!sheet.current?.contains(document.activeElement)) sheet.current?.focus({ preventScroll: true })
    return () => { document.body.style.overflow = previous; if (opener?.isConnected) opener.focus({ preventScroll: true }) }
  }, [open, mounted])

  useEffect(() => {
    setMounted(true)
  }, [])

  if (!open) return null

  if (!mounted) return null

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-4">
      <div
        className="absolute inset-0"
        style={{ backgroundColor: 'rgba(0,0,0,0.64)' }}
        onClick={onClose}
      />
      <div
        ref={sheet} role="dialog" aria-modal="true" aria-labelledby={title ? titleId : undefined} aria-label={title ? undefined : 'Dialog'} tabIndex={-1}
        onKeyDown={event => {
          if (event.defaultPrevented) return
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); return }
          if (event.key !== 'Tab') return
          const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]')).filter(el => el.getClientRects().length > 0)
          const first = controls[0], last = controls[controls.length - 1]
          if (!first) event.preventDefault()
          else if (event.shiftKey && (document.activeElement === first || document.activeElement === sheet.current)) { event.preventDefault(); last.focus() }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
        }}
        className="relative z-10 w-full max-w-md rounded-t-3xl p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:rounded-3xl sm:pb-6
                   max-h-[min(90dvh,720px)] overflow-y-auto animate-dialog-in shadow-2xl"
        style={{ backgroundColor: 'rgb(var(--bg))', border: '1px solid rgb(var(--border))' }}
      >
        {title && (
          <div className="flex items-center justify-between mb-5">
            <h2 id={titleId} className="text-lg font-semibold" style={{ color: 'rgb(var(--fg))' }}>
              {title}
            </h2>
            <button
              onClick={onClose}
              data-back-dismiss className="btn-ghost min-h-11 min-w-11 p-2 -mr-2"
              aria-label="Close"
            >
              <X size={20} />
            </button>
          </div>
        )}
        {children}
      </div>
    </div>,
    document.body
  )
}
