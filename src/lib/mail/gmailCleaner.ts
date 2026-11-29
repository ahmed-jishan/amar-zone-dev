import { GMAIL_BASE, gmailAuth, type MailAccount } from './gmailAuth'

export const GMAIL_PRESETS = [
  { id: 'promotions-6m', title: 'Old promotions', query: 'category:promotions older_than:6m' },
  { id: 'social-3m', title: 'Old social mail', query: 'category:social older_than:3m' },
  { id: 'unread-1y', title: 'Old unread mail', query: 'is:unread older_than:1y' },
  { id: 'large-10m', title: 'Over 10 MB', query: 'larger:10m' },
  { id: 'spam', title: 'Spam', query: 'in:spam' },
] as const
type PresetID = typeof GMAIL_PRESETS[number]['id']
const LIMIT = 2000
const BATCH = 100 // Smaller than Gmail's 1,000-ID limit to bound the recheck window and cancellation latency.
const LEGACY_PROTECTED = 'selfsync-gmail-protected-senders'
const prefix = (account: MailAccount) => `selfsync-gmail-op-v1:${encodeURIComponent(account.id)}:`
const addressBook = (account: MailAccount) => `selfsync-gmail-senders-v1:${encodeURIComponent(account.id)}`

export type MailProgress = { phase: string; done: number; total: number }
type Options = { signal?: AbortSignal; onProgress?: (progress: MailProgress) => void }
type Candidate = Readonly<{ id: string; historyId: string; inbox: boolean; spam: boolean }>
type Sample = Readonly<{ id: string; sender: string; subject: string }>
export type GmailPreview = Readonly<{
  id: string | null; account: MailAccount; presetId: PresetID; query: string; scanned: number; limited: boolean
  entries: readonly Candidate[]; samples: readonly Sample[]
}>
type State = 'ready' | 'moving' | 'moved' | 'undoing' | 'restored' | 'skipped' | 'changed'
type Entry = Candidate & { state: State }
type Operation = {
  version: 1; id: string; account: MailAccount; presetId: PresetID; created: number
  marker: string | null; undo: boolean; entries: Entry[]
}
const issued = new WeakSet<GmailPreview>()
const lastCheckpoint = new WeakMap<Operation, string>()
type Message = { id: string; historyId?: string; labelIds?: string[]; payload?: { headers?: { name: string; value: string }[] } }
const idOK = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,200}$/.test(value)
const userLabel = (value: unknown): value is string => typeof value === 'string' && /^Label_[A-Za-z0-9_-]+$/.test(value)
const title = (id: string) => GMAIL_PRESETS.find(preset => preset.id === id)?.title

function check(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Stopped. No further requests will be sent.', 'AbortError')
}

function wait(ms: number, signal?: AbortSignal) {
  check(signal)
  return new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(new DOMException('Stopped.', 'AbortError')) }
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve() }, ms)
    signal?.addEventListener('abort', abort, { once: true })
  })
}

async function api<T>(account: MailAccount, path: string, opts: Options, body?: object, allowMissing = false): Promise<T | null> {
  for (let attempt = 0; ; attempt++) {
    check(opts.signal)
    const token = gmailAuth.credential(account)
    const controller = new AbortController()
    const abort = () => controller.abort()
    const timer = setTimeout(abort, 30000)
    // Once a write is dispatched, record its acknowledgement before honoring a user cancellation.
    if (!body) opts.signal?.addEventListener('abort', abort, { once: true })
    let delay = 0
    try {
      const response = await fetch(`${GMAIL_BASE}${path}`, {
        method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) },
        body: body ? JSON.stringify(body) : undefined, signal: controller.signal, cache: 'no-store', redirect: 'error',
      })
      if (allowMissing && response.status === 404) return null
      if (response.ok) {
        if (response.status === 204 || path === '/messages/batchModify') return null
        return await response.json() as T
      }
      if (response.status === 401) { gmailAuth.invalidate(token); throw new Error('Gmail permission expired. Reconnect the same mailbox.') }
      const rate403 = response.status === 403 && (await response.json().catch(() => null))?.error?.errors?.some(
        (error: { reason?: string }) => ['rateLimitExceeded', 'userRateLimitExceeded'].includes(error.reason || '')
      )
      const transient = rate403 || [429, 500, 502, 503, 504].includes(response.status)
      const retry = response.headers.get('Retry-After')
      delay = retry === null ? 500 * 2 ** attempt : /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now()
      if (!transient || body || attempt >= 2 || !(delay <= 5000)) {
        throw new Error(transient ? `Gmail is busy (${response.status}). Wait and retry from this account.` : `Gmail refused the request (${response.status}). Check Gmail permission and API availability.`)
      }
    } finally {
      clearTimeout(timer)
      opts.signal?.removeEventListener('abort', abort)
    }
    opts.onProgress?.({ phase: 'Waiting to retry a metadata request', done: 0, total: 0 })
    await wait(Math.max(0, delay), opts.signal)
  }
}

function email(value: string) {
  const addr = value.trim().toLowerCase()
  return /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(addr) ? addr : null
}

function senderOf(message: Message) {
  const headers = message.payload?.headers?.filter(header => header.name.toLowerCase() === 'from') || []
  if (headers.length !== 1 || typeof headers[0].value !== 'string') return null
  const raw = headers[0].value.trim()
  const angle = raw.match(/^[^<>@\r\n]*<([^<>]+)>$/)
  return email(angle ? angle[1] : raw)
}

function readAddresses(key: string): string[] {
  const raw = localStorage.getItem(key)
  if (raw === null) return []
  const data: unknown = JSON.parse(raw)
  if (!Array.isArray(data) || !data.every(s => typeof s === 'string' && email(s))) throw new Error('Cannot verify the saved protected-sender list. Mail changes are blocked.')
  return data.map(s => email(s)!)
}

export function getProtectedSenders(account: MailAccount) {
  gmailAuth.credential(account)
  return Array.from(new Set([...readAddresses(LEGACY_PROTECTED), ...readAddresses(addressBook(account))])).sort()
}

export function mailWriteDisabled(): string | null {
  if (typeof navigator === 'undefined' || !navigator.locks?.request || !globalThis.crypto?.randomUUID) {
    return 'Preview only: this browser cannot safely coordinate cleanup and Undo across tabs.'
  }
  try { void localStorage.length } catch { return 'Preview only: device storage is unavailable for Undo history.' }
  return null
}

async function locked<T>(account: MailAccount, action: () => Promise<T>): Promise<T> {
  const reason = mailWriteDisabled()
  if (reason) throw new Error(reason)
  return navigator.locks.request(prefix(account), { ifAvailable: true }, async lock => {
    if (!lock) throw new Error('Another tab is working on this mailbox. Try again when it finishes.')
    gmailAuth.credential(account)
    return action()
  })
}

export function setProtectedSender(account: MailAccount, sender: string, protect: boolean) {
  return locked(account, async () => {
    const address = email(sender)
    if (!address) throw new Error('Enter one complete sender email address.')
    if (!protect && readAddresses(LEGACY_PROTECTED).includes(address)) throw new Error('This address is protected by an earlier device-wide rule.')
    const addresses = new Set(readAddresses(addressBook(account)))
    if (protect) addresses.add(address); else addresses.delete(address)
    localStorage.setItem(addressBook(account), JSON.stringify(Array.from(addresses)))
  })
}

async function metadata(account: MailAccount, id: string, mode: 'sample' | 'check' | 'location', opts: Options) {
  const params = new URLSearchParams({ format: mode === 'location' ? 'minimal' : 'metadata', fields: 'id,historyId,labelIds' })
  if (mode !== 'location') {
    params.set('fields', 'id,historyId,labelIds,payload(headers(name,value))')
    params.append('metadataHeaders', 'From')
    if (mode === 'sample') params.append('metadataHeaders', 'Subject')
  }
  const msg = await api<Message>(account, `/messages/${encodeURIComponent(id)}?${params}`, opts, undefined, true)
  if (msg && msg.id !== id) throw new Error('Gmail returned inconsistent message IDs. No further changes were requested.')
  return msg
}

function eligible(message: Message | null, protectedList: Set<string>, presetId: PresetID) {
  if (!message || !idOK(message.historyId) || !Array.isArray(message.labelIds) || !message.labelIds.every(l => typeof l === 'string')) return null
  const labels = message.labelIds
  if (labels.some(l => ['STARRED', 'IMPORTANT', 'TRASH', 'DRAFT', 'SENT'].includes(l)) || labels.includes('SPAM') !== (presetId === 'spam')) return null
  if ((presetId === 'unread-1y' && !labels.includes('UNREAD')) || (presetId === 'promotions-6m' && !labels.includes('CATEGORY_PROMOTIONS'))
    || (presetId === 'social-3m' && !labels.includes('CATEGORY_SOCIAL'))) return null
  const sender = senderOf(message)
  if (!sender || protectedList.has(sender)) return null
  return { sender, entry: Object.freeze({ id: message.id, historyId: message.historyId, inbox: labels.includes('INBOX'), spam: labels.includes('SPAM') }) }
}

async function readMany<T>(items: readonly T[], read: (item: T) => Promise<Message | null>) {
  const rows: (Message | null)[] = []
  for (let start = 0; start < items.length; start += 5) rows.push(...await Promise.all(items.slice(start, start + 5).map(read)))
  return rows
}

export async function previewGmail(account: MailAccount, presetId: string, opts: Options = {}): Promise<GmailPreview> {
  const preset = GMAIL_PRESETS.find(p => p.id === presetId)
  if (!preset) throw new Error('Unknown mail preset.')
  const protectedList = new Set(getProtectedSenders(account))
  const query = `${preset.query} -is:starred -is:important -in:trash`
  const ids = new Set<string>(), pages = new Set<string>()
  let cursor: string | undefined, limited = false
  do {
    const params = new URLSearchParams({ q: query, maxResults: '500', fields: 'messages(id),nextPageToken', includeSpamTrash: String(preset.id === 'spam') })
    if (cursor) params.set('pageToken', cursor)
    const page = await api<{ messages?: { id: string }[]; nextPageToken?: string }>(account, `/messages?${params}`, opts)
    if (!page || (page.messages !== undefined && !Array.isArray(page.messages))) throw new Error('Gmail returned an unreadable message list.')
    for (const row of page.messages || []) {
      if (!idOK(row?.id)) throw new Error('Gmail returned an invalid message ID.')
      if (ids.size === LIMIT && !ids.has(row.id)) { limited = true; break }
      ids.add(row.id)
    }
    cursor = page.nextPageToken
    if (cursor && (typeof cursor !== 'string' || pages.has(cursor))) throw new Error('Gmail pagination changed. Start a new preview.')
    if (cursor) pages.add(cursor)
    if (ids.size === LIMIT && cursor) limited = true
    opts.onProgress?.({ phase: 'Listing matches', done: ids.size, total: 0 })
  } while (cursor && !limited)

  const entries: Candidate[] = [], samples: Sample[] = [], listed = Array.from(ids)
  for (let i = 0; i < listed.length; i += 10) {
    const rows = await readMany(listed.slice(i, i + 10), id => metadata(account, id, samples.length < 5 ? 'sample' : 'check', opts))
    for (const row of rows) {
      const match = eligible(row, protectedList, preset.id)
      if (!match || !row) continue
      entries.push(match.entry)
      if (samples.length < 5) samples.push(Object.freeze({ id: row.id, sender: match.sender, subject: row.payload?.headers?.find(h => h.name.toLowerCase() === 'subject')?.value?.slice(0, 160) || '(no subject)' }))
    }
    opts.onProgress?.({ phase: 'Checking labels and senders', done: Math.min(i + 10, listed.length), total: listed.length })
  }
  check(opts.signal)
  gmailAuth.credential(account)
  const snapshot = Object.freeze({ id: globalThis.crypto?.randomUUID?.() ?? null, account: Object.freeze({ ...account }), presetId: preset.id, query,
    scanned: ids.size, limited, entries: Object.freeze(entries), samples: Object.freeze(samples) })
  issued.add(snapshot)
  return snapshot
}

function readOperation(account: MailAccount, id: string): Operation {
  const raw = localStorage.getItem(prefix(account) + id)
  if (!raw) throw new Error('No cleanup history for this account and operation on this device.')
  const op = JSON.parse(raw) as Operation
  const states: State[] = ['ready', 'moving', 'moved', 'undoing', 'restored', 'skipped', 'changed']
  if (op?.version !== 1 || !idOK(id) || op.id !== id || op.account?.id !== account.id || op.account.email !== account.email || !title(op.presetId)
    || !Number.isFinite(op.created) || typeof op.undo !== 'boolean' || (op.marker !== null && !userLabel(op.marker))
    || !Array.isArray(op.entries) || op.entries.length > LIMIT || new Set(op.entries.map(e => e?.id)).size !== op.entries.length
    || op.entries.some(e => !idOK(e?.id) || !idOK(e.historyId) || typeof e.inbox !== 'boolean' || typeof e.spam !== 'boolean' || !states.includes(e.state)
      || (!op.marker && ['moving', 'moved', 'undoing', 'restored'].includes(e.state)))) {
    throw new Error('The saved cleanup history cannot be verified. Mail changes are blocked.')
  }
  lastCheckpoint.set(op, raw)
  return op
}

function checkpoint(op: Operation) {
  const key = prefix(op.account) + op.id
  if (localStorage.getItem(key) !== (lastCheckpoint.get(op) ?? null)) throw new Error('Cleanup history was changed or cleared on this device. No further Gmail writes will be sent.')
  // A failed write MUST stop the operation. The previous checkpoint still describes any in-flight batch.
  const raw = JSON.stringify(op)
  try { localStorage.setItem(key, raw) }
  catch { throw new Error('Cannot save Undo history. Stopped; no further Gmail writes were sent.') }
  lastCheckpoint.set(op, raw)
}

function summary(op: Operation) {
  const count = (state: State) => op.entries.filter(e => e.state === state).length
  const ready = count('ready'), moved = count('moved'), uncertain = count('moving') + count('undoing')
  return { id: op.id, title: title(op.presetId)!, created: op.created, total: op.entries.length, ready, moved, uncertain,
    restored: count('restored'), skipped: count('skipped'), changed: count('changed'), undo: op.undo,
    canRetry: !op.undo && ready + uncertain > 0, canUndo: moved + uncertain > 0 }
}
export type MailHistory = ReturnType<typeof summary>

export function getGmailHistory(account: MailAccount): MailHistory[] {
  gmailAuth.credential(account)
  const keyPrefix = prefix(account), result: MailHistory[] = []
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (key?.startsWith(keyPrefix)) result.push(summary(readOperation(account, key.slice(keyPrefix.length))))
  }
  return result.sort((a, b) => b.created - a.created)
}

async function applyBatch(op: Operation, entries: Entry[], add: string[], remove: string[], opts: Options) {
  if (!entries.length) return
  check(opts.signal)
  for (const entry of entries) entry.state = op.undo ? 'undoing' : 'moving'
  checkpoint(op)
  await api(op.account, '/messages/batchModify', opts, { ids: entries.map(e => e.id), addLabelIds: add, removeLabelIds: remove })
  // batchModify returns no per-ID result. Verify actual locations rather than counting an empty 2xx as success.
  const rows = await readMany(entries, e => metadata(op.account, e.id, 'location', opts))
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i], row = rows[i], labels = row?.labelIds
    if (!row) entry.state = 'changed'
    else if (Array.isArray(labels)) {
      const marked = labels.includes(op.marker!), trashed = labels.includes('TRASH')
      const inbox = labels.includes('INBOX'), spam = labels.includes('SPAM')
      if (op.undo && !marked && !trashed && inbox === entry.inbox && spam === entry.spam) entry.state = 'restored'
      else if (!op.undo && marked && trashed && !inbox && !spam) entry.state = 'moved'
    }
  }
  checkpoint(op)
  if (entries.some(e => e.state === 'moving' || e.state === 'undoing')) throw new Error('Gmail acknowledged the batch but not every label change could be verified. Stopped; use the operation history to retry or undo.')
}

async function run(op: Operation, opts: Options) {
  check(opts.signal)
  const entries = op.entries.filter(e => op.undo ? ['moving', 'moved', 'undoing'].includes(e.state) : ['ready', 'moving'].includes(e.state))
  const phase = op.undo ? 'Checking and undoing' : 'Rechecking and moving'
  opts.onProgress?.({ phase, done: 0, total: entries.length })
  if (!op.undo && entries.length && !op.marker) {
    getProtectedSenders(op.account)
    const name = `SelfSync-Recovery-${crypto.randomUUID()}`
    const label = await api<{ id: string; name: string; type: string }>(op.account, '/labels?fields=id,name,type', opts, {
      name, labelListVisibility: 'labelHide', messageListVisibility: 'hide',
    })
    if (!label || label.name !== name || label.type !== 'user' || !userLabel(label.id)) throw new Error('Gmail did not verify the recovery label. No mail was moved.')
    op.marker = label.id
    checkpoint(op)
  }
  const marker = op.marker
  if (!marker || !entries.length) return summary(op)
  const groups = op.undo ? [0, 1, 2, 3].map(key => entries.filter(e => Number(e.inbox) + 2 * Number(e.spam) === key)) : [entries]
  const batches: Entry[][] = []
  for (const group of groups) for (let i = 0; i < group.length; i += BATCH) batches.push(group.slice(i, i + BATCH))
  let done = 0
  for (const chunk of batches) {
    const rows = await readMany(chunk, e => metadata(op.account, e.id, op.undo ? 'location' : 'check', opts))
    check(opts.signal)
    const protectedList = op.undo ? new Set<string>() : new Set(getProtectedSenders(op.account))
    const targets: Entry[] = []
    for (let index = 0; index < chunk.length; index++) {
      const entry = chunk[index]
      const row = rows[index], labels = row?.labelIds
      if (!row) { entry.state = 'changed'; continue }
      if (!Array.isArray(labels)) throw new Error('Gmail omitted message labels. Cannot safely continue this operation.')
      const marked = labels.includes(marker), trashed = labels.includes('TRASH')
      const inInbox = labels.includes('INBOX'), inSpam = labels.includes('SPAM')
      if (op.undo) {
        // TRASH alone is not evidence we moved it. Do not untrash unrelated or manually relocated mail.
        if (marked && trashed && !inInbox && !inSpam) targets.push(entry)
        else if (entry.state === 'undoing' && !marked && !trashed && inInbox === entry.inbox && inSpam === entry.spam) entry.state = 'restored'
        else if (entry.state !== 'moving' || marked || row.historyId !== entry.historyId) entry.state = 'changed'
        // A request may have lost its acknowledgement and still be in transit: keep unmarked, unchanged IDs unverified.
      } else if (entry.state === 'moving' && marked) {
        entry.state = trashed && !inInbox && !inSpam ? 'moved' : 'changed'
      } else if (!marked && row.historyId === entry.historyId && inInbox === entry.inbox && inSpam === entry.spam && eligible(row, protectedList, op.presetId)) {
        targets.push(entry)
      } else entry.state = 'skipped'
    }
    checkpoint(op)
    if (op.undo) {
      const original = [...(chunk[0].inbox ? ['INBOX'] : []), ...(chunk[0].spam ? ['SPAM'] : [])]
      await applyBatch(op, targets, original, [marker, 'TRASH'], opts)
    } else await applyBatch(op, targets, [marker, 'TRASH'], ['INBOX', 'SPAM'], opts)
    done += chunk.length
    opts.onProgress?.({ phase, done, total: entries.length })
    check(opts.signal)
  }
  return summary(op)
}

// Only an exact, previously reviewed snapshot enters here. Never search again while mutating.
export function trashGmailMatches(preview: GmailPreview, opts: Options = {}) {
  return locked(preview.account, async () => {
    check(opts.signal)
    if (!issued.has(preview) || !preview.id || !preview.entries.length || preview.entries.length > LIMIT) throw new Error('A nonempty frozen preview from this tab is required.')
    if (getGmailHistory(preview.account).some(op => op.id === preview.id)) throw new Error('This preview was already confirmed. Use its operation history.')
    const op: Operation = { version: 1, id: preview.id, account: preview.account, presetId: preview.presetId, created: Date.now(),
      marker: null, undo: false, entries: preview.entries.map(entry => ({ ...entry, state: 'ready' })) }
    checkpoint(op)
    return run(op, opts)
  })
}

export function continueGmailOperation(account: MailAccount, id: string, action: 'retry' | 'undo', opts: Options = {}) {
  return locked(account, async () => {
    check(opts.signal)
    const op = readOperation(account, id)
    if (action === 'undo') {
      op.undo = true
      for (const entry of op.entries) if (entry.state === 'ready') entry.state = 'skipped'
      checkpoint(op)
    } else if (op.undo) throw new Error('Undo was started. This cleanup cannot move messages again.')
    return run(op, opts)
  })
}
