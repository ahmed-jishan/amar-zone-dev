import { Capacitor, registerPlugin } from '@capacitor/core'
import { googleIdentity, hasNativeOAuthConfig, hasWebOAuthConfig, requestGoogleWebGrant, timedGoogleCall } from '@/lib/sync/gdrive-auth'

export type MailAccount = Readonly<{ id: string; email: string }>
export type MailAuthSnapshot = Readonly<{
  active: MailAccount | null; accounts: readonly Readonly<{ account: MailAccount; connected: boolean; remembered: boolean }>[]; epoch: number
}>
export const GMAIL_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me'
const MODIFY = 'https://www.googleapis.com/auth/gmail.modify'
// Gmail only allows permanent deletion with its full scope. Ask for it when that is chosen, never at sign-in.
const FULL = 'https://mail.google.com/'
const EMAIL = 'https://www.googleapis.com/auth/userinfo.email'
const ROSTER = 'selfsync-gmail-accounts-v1'
const LOCAL_SESSION_LIMIT_MS = 5 * 60_000
const CANCELLED = 'Gmail sign-in was cancelled.'
const FULL_DENIED = 'Google did not grant permission to delete permanently. Nothing was deleted.'
const INVALID_GRANT = 'Google did not return a Gmail grant with only the required permissions. No mailbox was connected.'
const WRONG_ACCOUNT = 'The selected Google account does not match the saved mailbox. No mailbox was changed.'
const INACTIVE = 'The Gmail account changed or the local session ended. Reconnect the same account to continue.'

type Grant = { accessToken: string; expiresAt: number }
// full stays with the entry after its token expires, so a reconnect in this session asks for the same access.
type Entry = { account: MailAccount; grant: Grant | null; remembered: boolean; full: boolean }
type AndroidGrant = { accessToken: string; scopes: string[]; expiresIn?: number }
type GmailConsent = { authorize(options?: { permanentDelete: true }): Promise<AndroidGrant> }
let consent: GmailConsent | undefined

export function gmailUnavailable(): string | null {
  if (Capacitor.isNativePlatform()) {
    if (Capacitor.getPlatform() !== 'android') return 'Mail Cleaner is unavailable in this native app. Use the web app to connect Gmail.'
    if (!hasNativeOAuthConfig()) return 'Gmail is not configured in this Android build. Your local features do not need a Google account.'
    if (!Capacitor.isPluginAvailable('GmailConsent')) return 'This Android app does not include separate Gmail consent. Use the web app to connect Gmail.'
    return null
  }
  if (!hasWebOAuthConfig()) return 'Gmail is not configured in this build. Your local features do not need a Google account.'
  return null
}

async function requestAndroidGrant(full: boolean) {
  let grant: AndroidGrant
  try {
    consent ??= registerPlugin<GmailConsent>('GmailConsent')
    grant = await (full ? consent.authorize({ permanentDelete: true }) : consent.authorize())
  } catch (err) {
    const code = (err as { code?: string } | null)?.code
    if (code === 'CANCELLED') throw new Error(CANCELLED)
    if (code === 'SCOPES_REJECTED') throw new Error(full ? FULL_DENIED : INVALID_GRANT)
    if (code === 'APK_REGISTRATION_MISMATCH') throw new Error('This installation does not match the registered SelfSync Android client, package and signing certificate. No Gmail account was connected.')
    if (code === 'BUSY') throw new Error('Finish the open Gmail sign-in before trying again.')
    if (code === 'PLAY_SERVICES_UNAVAILABLE') throw new Error('Google Play services are unavailable. No mailbox was connected.')
    throw new Error('Gmail authorization did not finish. No mailbox was connected.')
  }
  const scopes = new Set(Array.isArray(grant?.scopes) ? grant.scopes.map(s => s === EMAIL ? 'email' : s) : [])
  if (full) scopes.delete(MODIFY) // Already covered by full access.
  if (typeof grant?.accessToken !== 'string' || !/^[!-~]+$/.test(grant.accessToken) || scopes.size !== 3
    || !scopes.has('openid') || !scopes.has('email') || !scopes.has(full ? FULL : MODIFY)) throw new Error(full ? FULL_DENIED : INVALID_GRANT)

  const now = Date.now()
  // Without SDK expiry this is our local reconnect deadline, not Google's token lifetime.
  let expiresAt = now + LOCAL_SESSION_LIMIT_MS
  if (grant.expiresIn !== undefined) {
    expiresAt = now + Math.floor((grant.expiresIn - 30) * 1000)
    if (!Number.isFinite(grant.expiresIn) || !Number.isSafeInteger(expiresAt) || expiresAt <= now) {
      throw new Error('Google returned an expired or invalid Gmail grant.')
    }
  }
  return { accessToken: grant.accessToken, expiresAt }
}

function validAccount(value: unknown): value is MailAccount {
  const account = value as Partial<MailAccount> | null
  return typeof account?.id === 'string' && /^[!-~]{1,255}$/.test(account.id) && typeof account.email === 'string'
    && account.email.length <= 254 && /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(account.email)
}

const same = (a: MailAccount, b: MailAccount) => a.id === b.id && a.email === b.email
const conflicts = (a: MailAccount, b: MailAccount) => (a.id === b.id) !== (a.email === b.email)

function readRoster(): MailAccount[] {
  const raw = localStorage.getItem(ROSTER)
  if (raw === null) return []
  const rows: unknown = JSON.parse(raw)
  const ids = new Set<string>(), emails = new Set<string>()
  if (!Array.isArray(rows) || !rows.every(row => {
    if (!validAccount(row) || Object.keys(row).length !== 2 || ids.has(row.id) || emails.has(row.email)) return false
    ids.add(row.id); emails.add(row.email); return true
  })) throw new Error('Unrecognized Gmail account roster.')
  return rows
}

// Edit just the verified pair against the latest device roster. Never replace unreadable data,
// import a credential from storage, or resurrect other accounts forgotten by another tab.
function persist(account: MailAccount, remember: boolean): boolean {
  let rows: MailAccount[]
  try { rows = readRoster() } catch { return false }
  if (remember && rows.some(row => conflicts(row, account))) throw new Error(WRONG_ACCOUNT)
  const index = rows.findIndex(row => same(row, account))
  if (remember === (index !== -1)) return true
  if (remember) rows.push(account); else rows.splice(index, 1)
  const raw = rows.length ? JSON.stringify(rows) : null
  try {
    if (raw === null) localStorage.removeItem(ROSTER); else localStorage.setItem(ROSTER, raw)
    return localStorage.getItem(ROSTER) === raw
  } catch { return false } // A verified RAM session can still be used when device storage is unavailable.
}

function createGmailAuth() {
  const entries = new Map<string, Entry>(), listeners = new Set<() => void>()
  let active: Entry | null = null, lease: AbortController | null = null
  let view: MailAuthSnapshot = Object.freeze({ active: null, accounts: Object.freeze([]), epoch: 0 })
  let hydrated = false, timer: ReturnType<typeof setTimeout> | undefined
  let pending: { id?: string; cancel: () => void; removed: Set<string> } | null = null

  function hydrate(): void {
    if (hydrated || typeof window === 'undefined') return
    hydrated = true
    window.addEventListener?.('storage', event => {
      if (event.key !== ROSTER && event.key !== null) return
      try { if (event.storageArea && event.storageArea !== localStorage) return } catch { return }
      if (event.key === null) cancelConnect()
      loadRoster()
    })
    loadRoster()
  }

  function loadRoster() {
    let rows: MailAccount[]
    try { rows = readRoster() } catch { return }
    const saved = new Map(rows.map(a => [a.id, a.email])), emails = new Set<string>()
    let changed = false
    for (const entry of entries.values()) {
      if (entry.remembered && saved.get(entry.account.id) !== entry.account.email) {
        cancelForRemoval(entry.account.id)
        entry.grant = null
        entries.delete(entry.account.id); changed = true
      } else emails.add(entry.account.email)
    }
    for (const account of rows) {
      const existing = entries.get(account.id)
      if (existing && same(existing.account, account) && !existing.remembered) {
        existing.remembered = true; changed = true
      } else if (!existing && !emails.has(account.email)) {
        entries.set(account.id, { account: Object.freeze(account), grant: null, remembered: true, full: false }); changed = true
      }
    }
    if (changed) publish(active && entries.get(active.account.id) !== active ? null : undefined)
  }

  function snapshot(): MailAuthSnapshot { expire(); return view }
  function subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }

  function publish(next?: Entry | null) {
    const oldLease = lease
    if (next !== undefined) { active = next; lease = next ? new AbortController() : null }
    view = Object.freeze({ active: active?.account ?? null, epoch: view.epoch + Number(next !== undefined),
      accounts: Object.freeze(Array.from(entries.values(), e => Object.freeze({ account: e.account, connected: !!e.grant, remembered: e.remembered }))) })
    scheduleExpiry()
    // Abort handlers run synchronously: they must see the new state and cannot reuse the old credential.
    if (next !== undefined) oldLease?.abort()
    for (const listener of Array.from(listeners)) listener()
  }

  function scheduleExpiry() {
    clearTimeout(timer)
    let first = Infinity
    for (const { grant } of entries.values()) if (grant) first = Math.min(first, grant.expiresAt)
    if (!Number.isFinite(first)) return
    timer = setTimeout(() => { if (!expire()) scheduleExpiry() }, Math.min(0x7fffffff, Math.max(0, first - Date.now())))
    timer.unref?.()
  }

  function expire() {
    const now = Date.now()
    let changed = false, unavailable: boolean | undefined
    for (const entry of entries.values()) {
      if (entry.grant && (entry.grant.expiresAt <= now || (unavailable ??= gmailUnavailable() !== null))) {
        entry.grant = null; changed = true
      }
    }
    if (changed) publish(active && !active.grant ? null : undefined)
    return changed
  }

  async function connect(expected?: MailAccount, { permanentDelete = false } = {}): Promise<MailAccount> {
    hydrate()
    cancelConnect()
    const unavailable = gmailUnavailable()
    if (unavailable) throw new Error(unavailable)
    const wanted = expected && { id: expected.id, email: expected.email }
    if (wanted && !validAccount(wanted)) throw new Error(WRONG_ACCOUNT)
    const full = permanentDelete || !!(wanted && entries.get(wanted.id)?.full)
    let cancel!: () => void
    const cancelled = new Promise<never>((_, reject) => { cancel = () => reject(new Error(CANCELLED)) })
    const attempt = pending = { id: wanted?.id, cancel, removed: new Set<string>() }
    const stillConnecting = () => { if (pending !== attempt) throw new Error(CANCELLED) }
    const wait = <T>(request: Promise<T>) => Promise.race([request, cancelled])
    try {
      const grant = await wait(Capacitor.isNativePlatform() ? requestAndroidGrant(full) : requestGoogleWebGrant(full ? FULL : MODIFY))
      stillConnecting()
      if (typeof grant.accessToken !== 'string' || !/^[!-~]+$/.test(grant.accessToken) || !Number.isSafeInteger(grant.expiresAt) || grant.expiresAt <= Date.now()) {
        throw new Error('Google returned an expired or invalid Gmail grant.')
      }
      const identity = await wait(googleIdentity(grant.accessToken))
      stillConnecting()
      const account = Object.freeze({ id: identity.sub, email: identity.email })
      if (!validAccount(account)) throw new Error('Google did not return a verified account identity.')
      if (wanted && !same(wanted, account)) throw new Error(WRONG_ACCOUNT)
      if (attempt.removed.has(account.id)) throw new Error(CANCELLED)
      attempt.id = account.id
      const mailbox = await wait(timedGoogleCall(async signal => {
        stillConnecting()
        const response = await fetch(`${GMAIL_BASE}/profile?fields=emailAddress`, {
          headers: { Authorization: `Bearer ${grant.accessToken}` }, cache: 'no-store', redirect: 'error', signal,
        })
        return response.ok ? (await response.json()).emailAddress : null
      }))
      stillConnecting()
      if (typeof mailbox !== 'string' || mailbox.toLowerCase() !== identity.email) {
        throw new Error('Could not verify the selected Gmail mailbox. Your mailbox selection was not changed.')
      }
      if (grant.expiresAt <= Date.now()) throw new Error('The Gmail session ended before verification finished. Reconnect to continue.')
      for (const e of entries.values()) {
        if (conflicts(e.account, account) || (e.account.id !== account.id && e.grant?.accessToken === grant.accessToken)) throw new Error(WRONG_ACCOUNT)
      }
      const entry = entries.get(account.id) ?? { account, grant: null, remembered: false, full }
      entry.remembered = persist(entry.account, true) || entry.remembered
      entry.grant = grant; entry.full = full
      entries.set(account.id, entry)
      pending = null
      publish(entry)
      return entry.account
    } finally { if (pending === attempt) pending = null }
  }

  function cancelConnect(): void {
    pending?.cancel()
    pending = null
  }

  function switchAccount(id: string): boolean {
    hydrate(); cancelConnect(); expire()
    const entry = entries.get(id)
    if (!entry?.grant) return false
    if (active !== entry) publish(entry)
    return true
  }

  function cancelForRemoval(id: string) {
    if (id === active?.account.id || id === pending?.id) cancelConnect()
    else if (pending && !pending.id) pending.removed.add(id)
  }

  function disconnect(id?: string): void {
    hydrate()
    const target = id ?? active?.account.id
    if (id === undefined) cancelConnect(); else cancelForRemoval(id)
    const entry = target === undefined ? undefined : entries.get(target)
    if (!entry) return
    const wasConnected = !!entry.grant
    entry.grant = null
    const savedRemovalFailed = !persist(entry.account, false) && entry.remembered
    if (!savedRemovalFailed) entries.delete(entry.account.id)
    if (wasConnected || !savedRemovalFailed) publish(active === entry ? null : undefined)
    if (savedRemovalFailed) throw new Error('Gmail access ended for this mailbox, but its saved account could not be removed from this device. Check device storage and retry removal.')
  }

  function current(): MailAccount | null { return snapshot().active }
  function expiresAt(): number { expire(); return active?.grant?.expiresAt ?? 0 }

  function credential(expected: MailAccount): string {
    expire()
    if (!active?.grant || !expected || !same(active.account, expected)) throw new Error(INACTIVE)
    return active.grant.accessToken
  }

  function canDeleteForever(account: MailAccount): boolean {
    credential(account)
    return active!.full
  }

  function signalFor(account: MailAccount): AbortSignal {
    credential(account)
    return lease!.signal
  }

  function invalidate(token: string, capturedLease?: AbortSignal): void {
    if (!active?.grant || active.grant.accessToken !== token || (capturedLease && capturedLease !== lease?.signal)) return
    active.grant = null
    publish(null)
  }

  return { hydrate, snapshot, subscribe, connect, cancelConnect, switchAccount, disconnect, current, expiresAt, credential, canDeleteForever, signalFor, invalidate }
}

export const gmailAuth = createGmailAuth()
