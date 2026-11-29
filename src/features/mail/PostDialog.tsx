'use client'

import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

export default function PostDialog({ title, caption, bn, reader = false, onClose, children }: {
  title: string; caption?: string; bn: boolean; reader?: boolean; onClose: () => void; children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const labelled = useId()
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog.showModal()
    return () => { dialog.close(); if (opener?.isConnected) opener.focus({ preventScroll: true }) }
  }, [])
  if (typeof document === 'undefined') return null
  return createPortal(<dialog ref={ref} lang={bn ? 'bn' : 'en'} aria-labelledby={labelled}
    className={`post-theme post-dialog${reader ? ' post-dialog--reader' : ''}`}
    onCancel={e => { e.preventDefault(); onClose() }} onClick={e => {
      if (e.target !== e.currentTarget) return
      const r = e.currentTarget.getBoundingClientRect()
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose()
    }}>
    <div className="post-dialog-cap"><div>{caption && <span className="post-eyebrow">{caption}</span>}<h2 id={labelled}>{title}</h2></div>
      <button type="button" className="post-icon" data-back-dismiss aria-label={bn ? 'বন্ধ করুন' : 'Close'} onClick={onClose}><X size={19} aria-hidden="true" /></button>
    </div>
    {children}
  </dialog>, document.body)
}
