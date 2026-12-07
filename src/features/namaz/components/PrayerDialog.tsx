'use client';

import { useLayoutEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useSettingsStore } from '@/features/settings/store/settingsStore';

type PrayerDialogProps = {
  title: string;
  description?: string;
  id?: string;
  className?: string;
  initialFocus?: string;
  variant?: 'sheet' | 'alert';
  children: ReactNode;
  footer?: ReactNode;
  onDismiss: () => void;
};

function outside(dialog: HTMLDialogElement, x: number, y: number) {
  const bounds = dialog.getBoundingClientRect();
  return x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom;
}

export default function PrayerDialog({ title, description, id, className, initialFocus, variant = 'sheet', children, footer, onDismiss }: PrayerDialogProps) {
  const root = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const backdropPress = useRef(false);
  const label = useId();
  const detail = useId();
  const bn = useSettingsStore(s => s.language === 'bn');

  useLayoutEffect(() => {
    const dialog = root.current;
    if (!dialog) return;
    const opener = document.activeElement;
    const view = window.visualViewport;

    // The keyboard can reduce the visual viewport without resizing the layout viewport.
    const measure = () => {
      const height = view?.height ?? window.innerHeight;
      const top = view?.offsetTop ?? 0;
      const width = view?.width ?? window.innerWidth;
      const left = view?.offsetLeft ?? 0;
      dialog.style.setProperty('--prayer-view-height', `${height}px`);
      dialog.style.setProperty('--prayer-view-top', `${top}px`);
      dialog.style.setProperty('--prayer-view-bottom', `${Math.max(0, window.innerHeight - height - top)}px`);
      dialog.style.setProperty('--prayer-view-width', `${width}px`);
      dialog.style.setProperty('--prayer-view-left', `${left}px`);
      dialog.style.setProperty('--prayer-view-right', `${Math.max(0, window.innerWidth - width - left)}px`);
      dialog.toggleAttribute('data-compact', height < 500);
    };
    measure();
    view?.addEventListener('resize', measure);
    view?.addEventListener('scroll', measure);
    window.addEventListener('resize', measure);
    dialog.showModal();
    const titleBar = heading.current;
    const measureTitle = () => { if (titleBar) dialog.style.setProperty('--prayer-title-height', `${Math.ceil(titleBar.getBoundingClientRect().height)}px`); };
    measureTitle();
    const titleObserver = titleBar && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measureTitle) : null;
    if (titleBar) titleObserver?.observe(titleBar, { box: 'border-box' });

    return () => {
      titleObserver?.disconnect();
      view?.removeEventListener('resize', measure);
      view?.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
      if (dialog.open) dialog.close();
      queueMicrotask(() => {
        if (document.activeElement !== document.body || document.querySelector('dialog[open]')) return;
        if (opener instanceof HTMLElement && opener !== document.body && opener.isConnected && opener.getClientRects().length) opener.focus({ preventScroll: true });
      });
    };
  }, []);

  useLayoutEffect(() => {
    const dialog = root.current;
    if (!dialog?.open) return;
    const selected = initialFocus && dialog.querySelector<HTMLElement>(initialFocus);
    (selected || close.current)?.focus({ preventScroll: true });
  }, [initialFocus]);

  return <dialog ref={root} id={id} className={className ? `prayer-dialog ${className}` : 'prayer-dialog'} data-kind={variant}
    role={variant === 'alert' ? 'alertdialog' : undefined} aria-modal="true" aria-labelledby={label} aria-describedby={description ? detail : undefined}
    onCancel={event => { event.preventDefault(); onDismiss(); }}
    onPointerDown={event => { backdropPress.current = event.target === event.currentTarget && outside(event.currentTarget, event.clientX, event.clientY); }}
    onPointerCancel={() => { backdropPress.current = false; }}
    onClick={event => {
      if (variant === 'sheet' && backdropPress.current && event.target === event.currentTarget && outside(event.currentTarget, event.clientX, event.clientY)) onDismiss();
      backdropPress.current = false;
    }}
    onKeyDown={event => {
      if (event.key !== 'Tab' || event.defaultPrevented) return;
      const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, summary, [tabindex]')]
        .filter(element => element.tabIndex >= 0 && !element.matches(':disabled') && !element.closest('[inert], [hidden]') && element.getClientRects().length);
      const first = controls[0], last = controls.at(-1), active = document.activeElement;
      if (!first) event.preventDefault();
      else if (event.shiftKey && (active === first || !controls.includes(active as HTMLElement))) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && active === last) { event.preventDefault(); first.focus(); }
    }}>
    <header className="prayer-dialog-head" ref={heading}>
      <div><h2 id={label}>{title}</h2>{description && <p id={detail}>{description}</p>}</div>
      <button ref={close} className="prayer-button prayer-icon-button" type="button" data-back-dismiss onClick={onDismiss} aria-label={bn ? 'বন্ধ করুন' : 'Close'}>
        <X size={18} aria-hidden="true" />
      </button>
    </header>
    <div className="prayer-dialog-body">{children}</div>
    {footer && <footer className="prayer-dialog-footer">{footer}</footer>}
  </dialog>;
}
