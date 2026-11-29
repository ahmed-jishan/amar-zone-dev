import { Inflate } from 'pako'
import { buildBackupEnvelope, collectBackupPayload, type BackupModule, type BackupPayload } from '@/lib/backup'
import { compressText } from '@/lib/utils/compress'
import { decryptTransferText, encryptTransferText } from './crypto'
import { reviewRestore } from './restore-review'

export const MAX_TRANSFER_BYTES = 24 * 1024 * 1024
export const FAST_PROTOCOL_VERSION = 4
const PEER_SCHEMA = 'selfsync.reviewed-transfer'
const FRAME_SIZE = 1800
const MAX_FRAMES = 4096

// File/Drive recovery can carry prayer location; sharing with another device must not.
// Apply the same narrowing after validating older peers that did send these fields.
function peerSections(data: BackupPayload): BackupPayload {
  const result = { ...data }
  if (data.settings) {
    const appSettings = { ...data.settings.appSettings }
    for (const key of ['notificationsEnabled', 'notificationCategories', 'quietHoursEnabled', 'quietHoursStart', 'quietHoursEnd', 'voiceEnabled'] as const) delete appSettings[key]
    if (Object.keys(appSettings).length) result.settings = { appSettings }
    else delete result.settings
  }
  if (data.namaz?.settings) {
    result.namaz = { ...data.namaz }
    delete result.namaz.settings
    if (!Object.keys(result.namaz).length) delete result.namaz
  }
  if (data.prefs) {
    result.prefs = { ...data.prefs }
    delete result.prefs.location
    delete result.prefs.autoDetectLocation
    delete result.prefs.azanEnabled
    delete result.prefs.remindersEnabled
    if (result.prefs.prayerTimePreferences) {
      const times = { ...result.prefs.prayerTimePreferences }
      for (const key of Object.keys(times) as (keyof typeof times)[]) {
        times[key] = { ...times[key] }
        delete times[key].alertsEnabled
      }
      result.prefs.prayerTimePreferences = times
    }
    if (!Object.keys(result.prefs).length) delete result.prefs
  }
  if (data.namazExtras) {
    result.namazExtras = { ...data.namazExtras }
    delete result.namazExtras.notifications
    if (!Object.keys(result.namazExtras).length) delete result.namazExtras
  }
  return result
}

export async function buildTransfer(selected: Partial<Record<BackupModule, boolean>>, password: string) {
  if (password.trim().length < 8) throw new Error('Use at least 8 characters for the transfer password.')
  if (!Object.values(selected).some(value => value === true)) throw new Error('Select at least one section to send.')
  const snapshot = await buildBackupEnvelope(peerSections(collectBackupPayload(selected)))
  // Old receivers auto-applied a bare backup envelope, even with a newer minor version.
  const text = JSON.stringify({ schema: PEER_SCHEMA, version: 1, snapshot })
  if (new TextEncoder().encode(text).byteLength > MAX_TRANSFER_BYTES) throw new Error('Too large for one transfer. Select fewer sections.')
  const raw = await encryptTransferText(compressText(text), password)
  if (raw.length > MAX_TRANSFER_BYTES) throw new Error('Too large for one transfer. Select fewer sections.')
  return raw
}

export async function previewTransfer(raw: string, password: string, signal?: AbortSignal) {
  if (raw.length > MAX_TRANSFER_BYTES) throw new Error('Transfer exceeds the size limit.')
  const { text, compressed } = await decryptTransferText(raw, password).catch(() => {
    throw new Error('Cannot unlock this transfer. Check the password and scan again.')
  })
  signal?.throwIfAborted()
  let json = text
  if (compressed) {
    const inflater = new Inflate()
    const decoder = new TextDecoder()
    const parts: string[] = []
    let bytes = 0
    inflater.onData = chunk => {
      bytes += chunk.byteLength
      if (bytes > MAX_TRANSFER_BYTES) throw new Error('Expanded transfer exceeds the size limit.')
      parts.push(decoder.decode(chunk, { stream: true }))
    }
    if (!inflater.push(Uint8Array.from(atob(text), c => c.charCodeAt(0)), true) || inflater.err) throw new Error('Unreadable compressed transfer.')
    json = parts.join('') + decoder.decode()
  }
  let input: unknown
  try { input = JSON.parse(json) } catch { throw new Error('Not a readable backup snapshot.') }
  if (input && typeof input === 'object' && 'schema' in input && input.schema === PEER_SCHEMA) {
    if (!('version' in input) || input.version !== 1 || !('snapshot' in input)) throw new Error('Unsupported peer transfer version.')
    input = input.snapshot
  }
  return reviewRestore(input, signal, { select: peerSections })
}

export function opticalFrames(raw: string) {
  const total = Math.ceil(raw.length / FRAME_SIZE)
  if (!total || total > MAX_FRAMES) throw new Error('Too many optical frames. Select fewer sections or use Fast Transfer.')
  const id = crypto.randomUUID()
  return Array.from({ length: total }, (_, index) => JSON.stringify({ id, index, total, data: raw.slice(index * FRAME_SIZE, (index + 1) * FRAME_SIZE) }))
}

export class OpticalReceiver {
  private id = ''
  private total = 0
  private parts = new Map<number, string>()

  read(text: string) {
    if (text.length > 3600) return null
    let frame: { id?: string; index?: number; total?: number; data?: string } | null
    try { frame = JSON.parse(text) } catch { return null }
    if (!frame) return null
    const { id, index, total, data } = frame
    if (typeof id !== 'string' || !id || id.length > 128 || typeof data !== 'string' || !data || data.length > 2400 ||
        typeof total !== 'number' || !Number.isSafeInteger(total) || total < 1 || total > MAX_FRAMES ||
        typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0 || index >= total) return null
    if (this.id && (this.id !== id || this.total !== total)) return null
    this.id = id
    this.total = total
    if (!this.parts.has(index)) this.parts.set(index, data)
    const received = this.parts.size
    return { received, total, raw: received === total ? Array.from({ length: total }, (_, i) => this.parts.get(i)).join('') : null }
  }
}

export function handshakePeerId(text: string): string | null {
  if (text.length > 1024) return null
  try {
    const value = JSON.parse(text)
    return value?.type === 'webrtc-handshake' && typeof value.peerId === 'string' && /^[a-zA-Z0-9_-]{8,128}$/.test(value.peerId) &&
      (value.protocolVersion === undefined || [2, 3, FAST_PROTOCOL_VERSION].includes(value.protocolVersion)) ? value.peerId : null
  } catch { return null }
}
