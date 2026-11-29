const prefix = 'pbkdf2-sha256$600000$'
const retryKey = 'selfsync-pin-retry-v1'

export function normalizePin(pin: string): string {
  return pin.replace(/[০-৯]/g, digit => String(digit.charCodeAt(0) - 0x09e6))
}

export function validPin(pin: string): boolean {
  return /^\d{4,6}$/.test(normalizePin(pin))
}

export function isLegacyPinHash(value?: string): boolean {
  return typeof value === 'string' && /^-?\d{1,10}$/.test(value)
}

// Shipped versions persisted these verifiers. Upgrade only after a successful unlock.
function legacyHash(pin: string): string {
  let hash = 0
  for (let i = 0; i < pin.length; i++) {
    const c = pin.charCodeAt(i)
    hash = (hash << 5) - hash + c
    hash |= 0
  }
  return String(hash)
}

async function derive(pin: string, salt: Uint8Array<ArrayBuffer>): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(normalizePin(pin)), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt }, key, 256)
  return Array.from(new Uint8Array(bits), n => n.toString(16).padStart(2, '0')).join('')
}

export async function hashPin(pin: string): Promise<string> {
  if (!validPin(pin)) throw new Error('Use 4 to 6 digits.')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const hex = Array.from(salt, n => n.toString(16).padStart(2, '0')).join('')
  return `${prefix}${hex}$${await derive(pin, salt)}`
}

export async function verifyPin(pin: string, stored?: string): Promise<boolean> {
  if (!stored || pin.length < 4 || pin.length > 8) return false
  if (isLegacyPinHash(stored)) return legacyHash(pin) === stored || legacyHash(normalizePin(pin)) === stored
  const parts = /^pbkdf2-sha256\$600000\$([0-9a-f]{32})\$([0-9a-f]{64})$/.exec(stored)
  if (!parts || !validPin(pin)) return false
  return (await derive(pin, Uint8Array.from(parts[1].match(/../g)!, v => parseInt(v, 16)))) === parts[2]
}

let retry = { failures: 0, until: 0 }
function retries() {
  try {
    const s = JSON.parse(localStorage.getItem(retryKey) || 'null')
    if (s && Number.isSafeInteger(s.failures) && s.failures >= 0 && Number.isFinite(s.until)) retry = s
  } catch { /* Memory still enforces the cooldown if storage becomes unavailable. */ }
  return retry
}

function saveRetries(failures: number, until: number) {
  retry = { failures, until }
  try {
    if (failures) localStorage.setItem(retryKey, JSON.stringify(retry))
    else localStorage.removeItem(retryKey)
  } catch { /* Keep the in-memory state. */ }
}

export const pinRetryUntil = () => retries().until
export const resetPinRetries = () => saveRetries(0, 0)

export async function checkPinAttempt(pin: string, stored?: string, now = Date.now()): Promise<'ok' | 'wrong' | 'wait'> {
  const { until, failures } = retries()
  if (until > now) return 'wait'
  if (await verifyPin(pin, stored)) {
    resetPinRetries()
    return 'ok'
  }
  const count = failures + 1
  const delay = count < 5 ? 0 : Math.min(900000, 30000 * 2 ** Math.min(count - 5, 5))
  saveRetries(count, delay ? now + delay : 0)
  return delay ? 'wait' : 'wrong'
}
