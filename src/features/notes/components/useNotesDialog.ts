import { useCallback, useRef, type DialogHTMLAttributes, type MouseEvent, type PointerEvent } from 'react'

function isBackdrop(event: MouseEvent<HTMLDialogElement> | PointerEvent<HTMLDialogElement>) {
  if (event.target !== event.currentTarget) return false
  const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect()
  return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom
}

export default function useNotesDialog(visible: boolean, dismiss: () => void) {
  const dialog = useRef<HTMLDialogElement | null>(null)
  const backdropPressed = useRef(false)
  const opener = useRef<{ dialog: HTMLDialogElement; element: Element | null } | null>(null)
  // Attach in DOM order so the reader opens before its editor when returning to Notes.
  const ref = useCallback((node: HTMLDialogElement | null) => {
    if (!node) {
      const current = dialog.current
      if (current?.open) {
        const restore = current.contains(current.ownerDocument.activeElement)
        const target = opener.current?.element
        current.close()
        if (restore && target instanceof HTMLElement && target.isConnected && target.getClientRects().length) {
          target.focus({ preventScroll: true })
        }
      }
      backdropPressed.current = false
    }
    dialog.current = node
    if (visible && node && !node.open) {
      if (opener.current?.dialog !== node) opener.current = { dialog: node, element: node.ownerDocument.activeElement }
      node.showModal()
      node.querySelector<HTMLElement>('[data-notes-dialog-focus]')?.focus({ preventScroll: true })
    }
  }, [visible])

  const events: DialogHTMLAttributes<HTMLDialogElement> = {
    onCancel: event => {
      if (event.target !== event.currentTarget) return
      event.preventDefault()
      if (event.currentTarget.open) dismiss()
    },
    onPointerDown: event => { backdropPressed.current = event.button === 0 && isBackdrop(event) },
    onClick: event => {
      if (backdropPressed.current && isBackdrop(event)) dismiss()
      backdropPressed.current = false
    },
    onKeyDown: event => {
      if (event.key !== 'Tab' || event.defaultPrevented) return
      const root = event.currentTarget
      const controls = Array.from(root.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, summary, [tabindex]'))
        .filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length > 0)
      const first = controls[0], last = controls.at(-1)
      const focused = root.ownerDocument.activeElement
      if (!first) event.preventDefault()
      else if (!controls.some(el => el === focused) || (event.shiftKey ? focused === first : focused === last)) {
        const target = event.shiftKey ? last : first
        event.preventDefault()
        target?.focus()
      }
    },
  }

  return { dialog, dialogProps: { ref, ...events } }
}
