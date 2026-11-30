import { classifyJobMail } from '@/features/mail/jobs/classify'
import type { JobObservation } from '@/features/mail/jobs/types'
import type { MailAccount } from './gmailAuth'
import { gmailGuard, gmailRequest, GmailRequestError } from './gmailRequest'
import { mailPageToken, mailRowOf, validMailId, type MailboxMetadata } from './mailbox'

const PAGE = 100, MAX_PAGES = 500, MAX_IDS = 25_000, PARALLEL = 4, SNIPPET = 256
const HISTORY_FIELDS = 'history(id,messages(id),messagesAdded(message(id)),messagesDeleted(message(id)),labelsAdded(message(id)),labelsRemoved(message(id))),nextPageToken,historyId'
const metadata = new URLSearchParams({ format: 'metadata', fields: 'id,threadId,internalDate,labelIds,snippet,payload(headers(name,value))' })
for (const name of ['From', 'To', 'Subject', 'Date']) metadata.append('metadataHeaders', name)

const malformed = () => new Error('Gmail returned invalid job sync data. No sync checkpoint was advanced.')
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw malformed()
  return value as Record<string, unknown>
}
function items(value: unknown, max: number): unknown[] {
  if (value === undefined) return [] // Gmail omits empty repeated fields.
  if (!Array.isArray(value) || value.length > max) throw malformed()
  return value
}
function cursor(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{1,20}$/.test(value)) throw new Error('Invalid Gmail history ID.')
  return value // Never convert a Gmail cursor to a JS number.
}
const precedes = (a: string, b: string) => a.padStart(20, '0') < b.padStart(20, '0')
function messageId(value: unknown): string {
  if (!validMailId(value)) throw new Error('Invalid Gmail message ID in job sync.')
  return value
}
const referencedId = (ref: unknown) => messageId(record(ref).id)

export async function collectJobChanges(account: MailAccount, historyId: string | null, trackedIds: readonly string[], signal: AbortSignal,
  onProgress?: (count: number) => void): Promise<{ historyId: string; rows: JobObservation[]; removed: string[] }> {
  const { check } = gmailGuard(account, signal)
  if (historyId !== null) cursor(historyId)
  if (!Array.isArray(trackedIds) || trackedIds.length > MAX_IDS) throw new Error('Invalid or oversized list of tracked Gmail messages.')
  const tracked = new Set(Array.from(trackedIds, messageId))
  const pending = new Map<string, 'read' | 'removed'>()
  function mark(id: string, action: 'read' | 'removed') {
    pending.set(id, action)
    if (pending.size > MAX_IDS) throw new Error('Too many Gmail messages for one job sync. No sync checkpoint was advanced.')
  }

  const run = new AbortController(), stop = () => run.abort()
  signal.addEventListener('abort', stop, { once: true })
  async function get<T>(path: string) {
    check()
    const data = await gmailRequest<T>(account, path, { signal: run.signal })
    check()
    return data
  }
  async function pages(path: '/messages' | '/history', params: URLSearchParams, consume: (page: Record<string, unknown>) => void) {
    const tokens = new Set<string>()
    for (let n = 0; n < MAX_PAGES; n++) {
      const page = record(await get(`${path}?${params}`))
      if ('error' in page) throw malformed()
      consume(page)
      if (page.nextPageToken === undefined) return
      const next = mailPageToken(page.nextPageToken)
      if (tokens.has(next)) throw new Error('Gmail repeated a page token. No sync checkpoint was advanced.')
      tokens.add(next); params.set('pageToken', next)
    }
    throw new Error('Too many Gmail pages for one job sync. No sync checkpoint was advanced.')
  }
  async function history(start: string): Promise<string | null> {
    let last = start, end = start
    try {
      await pages('/history', new URLSearchParams({ startHistoryId: start, maxResults: String(PAGE), fields: HISTORY_FIELDS }), page => {
        const checkpoint = page.historyId !== undefined || page.nextPageToken === undefined
        if (checkpoint) end = cursor(page.historyId)
        // History records are chronological. A later event supersedes a tombstone; use a GET for ambiguous changes within one record.
        for (const entry of items(page.history, PAGE)) {
          const change = record(entry), at = cursor(change.id), changed = new Set<string>()
          if (precedes(at, last)) throw malformed()
          last = at
          for (const ref of items(change.messages, MAX_IDS)) mark(referencedId(ref), 'read')
          for (const key of ['messagesAdded', 'labelsAdded', 'labelsRemoved']) {
            for (const event of items(change[key], MAX_IDS)) {
              const id = referencedId(record(event).message)
              changed.add(id); mark(id, 'read')
            }
          }
          for (const event of items(change.messagesDeleted, MAX_IDS)) {
            const id = referencedId(record(event).message)
            mark(id, changed.has(id) ? 'read' : 'removed')
          }
        }
        if (checkpoint && precedes(end, last)) throw malformed()
      })
    } catch (error) {
      if (!(error instanceof GmailRequestError && error.status === 404)) throw error
      check()
      return null // Only history.list's 404 means to start a new baseline.
    }
    return end
  }
  async function observe(id: string): Promise<JobObservation | null> {
    const path = `/messages/${id}`
    try {
      const message = await get<MailboxMetadata>(`${path}?${metadata}`)
      if (!validMailId(message?.threadId) || (message.internalDate !== undefined && typeof message.internalDate !== 'string')
        || (message.snippet !== undefined && typeof message.snippet !== 'string')) throw malformed()
      if (message.payload !== undefined) {
        for (const header of items(record(message.payload).headers, 256)) {
          const { name, value } = record(header)
          if (typeof name !== 'string' || typeof value !== 'string') throw malformed()
        }
      }
      const row = mailRowOf(message, id)
      if (row.labelIds.some(label => label === 'SPAM' || label === 'TRASH' || label === 'DRAFT')) return null
      if (message.snippet === undefined) {
        // Gmail may suppress the snippet in metadata format. Never request a payload, even for the fallback.
        const preview = await get<{ id: string; snippet?: string }>(`${path}?format=full&fields=id,snippet`)
        if (preview?.id !== id || (preview.snippet !== undefined && typeof preview.snippet !== 'string')) throw malformed()
        row.snippet = preview.snippet ?? ''
      }
      row.snippet = row.snippet.slice(0, SNIPPET)
      const { decision, stage, reason, company, role, reference } = classifyJobMail(row, account.email)
      return { id, threadId: row.threadId, date: row.date, sent: row.labelIds.includes('SENT'), decision, stage, reason, company, role, reference }
    } catch (error) {
      if (!(error instanceof GmailRequestError && error.status === 404)) throw error
      check()
      return null // This specific message disappeared, not the mailbox history.
    }
  }

  try {
    let end = historyId === null ? null : await history(historyId)
    if (end === null) {
      pending.clear() // Discard any partial pages from the expired history.
      for (const id of tracked) mark(id, 'read') // An older tracked source can change outside the initial search window.
      const start = cursor(record(await get('/profile?fields=historyId')).historyId)
      await pages('/messages', new URLSearchParams({ q: 'newer_than:90d -in:drafts', includeSpamTrash: 'false', maxResults: String(PAGE),
        fields: 'messages(id),nextPageToken' }), page => {
        if (page.messages === undefined && Object.keys(page).some(k => k !== 'nextPageToken' && k !== 'resultSizeEstimate')) throw malformed()
        for (const ref of items(page.messages, PAGE)) mark(referencedId(ref), 'read')
      })
      // Catch changes during enumeration. Changes after this checkpoint will also appear in the next incremental sync.
      end = await history(start)
      if (end === null) throw new Error('Gmail history expired during the scan. Sync again. No sync checkpoint was advanced.')
    }

    const rows: JobObservation[] = [], removed: string[] = [], entries = Array.from(pending)
    for (let i = 0; i < entries.length; i += PARALLEL) {
      check()
      const batch = entries.slice(i, i + PARALLEL)
      const settled = await Promise.all(batch.map(([id, action]) => action === 'read' ? observe(id) : null))
      check()
      for (const [j, row] of settled.entries()) {
        if (row) rows.push(row); else removed.push(batch[j][0])
      }
      onProgress?.(i + batch.length)
    }
    check()
    return { historyId: end, rows, removed }
  } finally {
    stop() // A failed request must not leave its parallel siblings fetching previews.
    signal.removeEventListener('abort', stop)
  }
}
