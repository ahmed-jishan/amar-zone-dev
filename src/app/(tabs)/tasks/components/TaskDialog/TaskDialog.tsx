'use client';

import { createContext, useContext, useEffect, useId, useRef, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { X } from 'lucide-react';
import { useSettingsStore } from '@/features/settings/store/settingsStore';

type Props = {
  title: string;
  subtitle?: string;
  kind?: 'sheet' | 'editor' | 'alert' | 'palette';
  initialFocus?: string;
  onDismiss: () => void;
  children: ReactNode;
  footer?: ReactNode;
};

export const TaskDialogFocus = createContext<RefObject<HTMLElement> | null>(null);

export function taskOverlayOpen() {
  return Array.from(document.querySelectorAll('dialog[open], [aria-modal="true"]')).some(node => node.getClientRects().length > 0);
}

export default function TaskDialog({ title, subtitle, kind = 'sheet', initialFocus, onDismiss, children, footer }: Props) {
  const root = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const backdropPress = useRef(false);
  const label = useId();
  const description = useId();
  const bn = useSettingsStore(s => s.language === 'bn');
  const workspaceFocus = useContext(TaskDialogFocus);

  useEffect(() => {
    const dialog = root.current;
    if (!dialog) return;
    const active = document.activeElement;
    const opener = workspaceFocus?.current ?? active;
    const viewport = window.visualViewport;
    const measure = () => {
      if (!viewport || viewport.scale !== 1) {
        for (const property of ['--az-visible-height', '--az-visible-top', '--az-visible-bottom']) dialog.style.removeProperty(property);
        return;
      }
      dialog.style.setProperty('--az-visible-height', `${viewport.height}px`);
      dialog.style.setProperty('--az-visible-top', `${viewport.offsetTop}px`);
      dialog.style.setProperty('--az-visible-bottom', `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`);
    };
    measure();
    viewport?.addEventListener('resize', measure);
    viewport?.addEventListener('scroll', measure);
    dialog.showModal();
    return () => {
      viewport?.removeEventListener('resize', measure);
      viewport?.removeEventListener('scroll', measure);
      if (dialog.open) dialog.close();
      queueMicrotask(() => {
        if (document.querySelector('dialog[open]')) return;
        if (opener instanceof HTMLElement && opener !== document.body && opener.isConnected && opener.getClientRects().length > 0) opener.focus({ preventScroll: true });
        else document.querySelector<HTMLElement>('[data-task-focus-return]')?.focus({ preventScroll: true });
      });
    };
  }, [workspaceFocus]);

  useEffect(() => {
    if (!root.current?.open) return;
    const target = initialFocus ? root.current.querySelector<HTMLElement>(initialFocus) : null;
    (target || close.current)?.focus({ preventScroll: true });
  }, [initialFocus]);

  function outside(event: MouseEvent<HTMLDialogElement>) {
    if (event.target !== event.currentTarget) return false;
    const bounds = event.currentTarget.getBoundingClientRect();
    return event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom;
  }

  return <dialog ref={root} className="az-dialog fixed" data-task-sheet data-kind={kind} role={kind === 'alert' ? 'alertdialog' : undefined}
    aria-modal="true" aria-labelledby={label} aria-describedby={subtitle ? description : undefined}
    onCancel={event => { event.preventDefault(); onDismiss(); }}
    onPointerDown={event => { backdropPress.current = outside(event); }}
    onClick={event => {
      if (backdropPress.current && outside(event) && kind !== 'alert') onDismiss();
      backdropPress.current = false;
    }}
    onKeyDown={event => {
      if (event.key !== 'Tab' || event.defaultPrevented) return;
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, summary, [tabindex]'))
        .filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert], [hidden]') && el.getClientRects().length > 0);
      const first = controls[0], last = controls.at(-1);
      if (!first) { event.preventDefault(); return; }
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === event.currentTarget)) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && active === last) { event.preventDefault(); first.focus(); }
    }}>
    <header className="az-dialog-header">
      <div className="az-dialog-label"><h2 id={label}>{title}</h2>{subtitle && <p id={description}>{subtitle}</p>}</div>
      <button ref={close} type="button" className="az-dialog-close" data-back-dismiss aria-label={bn ? 'বন্ধ করুন' : 'Close'} onClick={onDismiss}><X size={19} aria-hidden="true" /></button>
    </header>
    <div className="az-dialog-body az-scrollbar">{children}</div>
    {footer && <footer className="az-dialog-footer">{footer}</footer>}
  </dialog>;
}
