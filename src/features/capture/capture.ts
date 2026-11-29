export const MAX_TEXT = 4096
export const LIFETIME_MS = 5 * 60_000
export type Destination = 'task' | 'note'
type WidgetRoute = '/tasks/?action=add' | '/money/?action=expense'
export type SharePreview = Readonly<{ id: number; source: 'share'; text: string; truncated: boolean; expiresAt: number }>
type Delivery = SharePreview | { source: 'widget'; route: WidgetRoute }

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function textPrefix(text: string, limit: number) {
  const prefix = text.slice(0, limit)
  return /[\ud800-\udbff]$/.test(prefix) ? prefix.slice(0, -1) : prefix
}

export function decodeCapture(raw: unknown, now: number): Delivery | null {
  if (!record(raw) || typeof raw.id !== 'number' || !Number.isSafeInteger(raw.id) || raw.id <= 0 ||
      typeof raw.expiresAt !== 'number' || !Number.isSafeInteger(raw.expiresAt) ||
      raw.expiresAt <= now || raw.expiresAt - now > LIFETIME_MS) return null
  if (raw.source === 'widget' && raw.mime === undefined && raw.text === undefined) {
    if (raw.action === 'task') return { source: 'widget', route: '/tasks/?action=add' }
    if (raw.action === 'expense') return { source: 'widget', route: '/money/?action=expense' }
    return null
  }
  if (raw.source !== 'share' || raw.action !== 'send' || raw.mime !== 'text/plain' ||
      typeof raw.text !== 'string' || typeof raw.truncated !== 'boolean') return null
  const text = textPrefix(raw.text, MAX_TEXT).replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').trim()
  return text ? { source: 'share', id: raw.id, expiresAt: raw.expiresAt, text, truncated: raw.truncated || raw.text.length > MAX_TEXT } : null
}

/** Owned by one mount of the unlocked shell. No callback, event or pending promise can reuse a dismissed preview. */
export function openCaptureInbox(io: {
  take: () => Promise<unknown>; visible: () => boolean; now: () => number
  preview: (draft: SharePreview | null) => void; navigate: (route: WidgetRoute) => void
  release: (id: number) => void; unavailable: () => void
}) {
  let open = true
  let epoch = 0
  let reading = false
  let writing = false
  let signalled = false
  let current: SharePreview | null = null

  async function pull(): Promise<void> {
    if (!open || !io.visible()) return
    if (current || reading) { signalled = true; return }
    signalled = false
    reading = true
    const before = epoch
    try {
      const raw = await io.take()
      const active = open && before === epoch && io.visible()
      const item = active ? decodeCapture(raw, io.now()) : null
      if (item?.source === 'share') {
        current = item
        io.preview(item)
      } else if (item?.source === 'widget') {
        io.navigate(item.route)
      } else if (record(raw)) {
        if (raw.source === 'share' && typeof raw.id === 'number' && Number.isSafeInteger(raw.id)) io.release(raw.id)
        if (active && raw.unavailable === true) io.unavailable()
      }
    } catch {
      if (open && before === epoch && io.visible()) io.unavailable()
    } finally {
      reading = false
      if (signalled && !current) void pull()
    }
  }

  function discard() {
    epoch++
    const old = current
    current = null
    if (!old) return
    io.preview(null)
    io.release(old.id)
  }

  function cancel(item: SharePreview) {
    if (current !== item) return
    discard()
    if (signalled) void pull()
  }

  return {
    pull, discard, cancel,
    close() { open = false; discard() },
    confirm(id: number, write: (text: string) => boolean): 'saved' | 'refused' | 'failed' | 'stale' {
      const item = current
      if (!item || item.id !== id || writing) return 'stale'
      if (!open || !io.visible() || io.now() >= item.expiresAt) { cancel(item); return 'stale' }
      writing = true
      try {
        if (!write(item.text)) return 'refused' // No mutation. Keep the review available until its original expiry.
        discard()
        return 'saved'
      } catch {
        discard() // The store may already have mutated; never offer to replay an ambiguous write.
        return 'failed'
      } finally {
        writing = false
        if (!current && signalled) void pull()
      }
    },
  }
}
