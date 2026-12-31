import { gmailAuth, type MailAccount } from './gmailAuth'
import { gmailGuard, gmailRequest, GmailRequestError } from './gmailRequest'
import { mailPageToken, validMailId, type MailRow } from './mailbox'

export type ActionRow = Pick<MailRow, 'id' | 'labelIds'>
export type BulkAction = 'trash' | 'undoTrash' | 'restore' | 'archive' | 'read' | 'unread' | 'notSpam'
export type BulkResult = Readonly<{ done: readonly string[]; failed: readonly string[]; error?: unknown }>
type Options = { signal?: AbortSignal; onProgress?: (done: number, total: number) => void }
type Change = { add: string[]; remove: string[] }

const BATCH = 100, PARALLEL = 5
export const EMPTY_TRASH_LIMIT = 5000

// Undo and restore differ: only Undo knows where a letter was before it was deleted.
function changeFor({ labelIds }: ActionRow, action: BulkAction): Change | null {
  const has = (label: string) => labelIds.includes(label)
  switch (action) {
    case 'trash': return has('DRAFT') || has('TRASH') ? null : { add: ['TRASH'], remove: ['INBOX', 'SPAM'] }
    case 'undoTrash': return { add: ['INBOX', 'SPAM'].filter(has), remove: ['TRASH'] }
    case 'restore': return { add: has('SENT') || has('DRAFT') ? [] : ['INBOX'], remove: ['TRASH'] }
    case 'archive': return { add: [], remove: ['INBOX'] }
    case 'read': return { add: [], remove: ['UNREAD'] }
    case 'unread': return { add: ['UNREAD'], remove: [] }
    case 'notSpam': return { add: ['INBOX'], remove: ['SPAM'] }
  }
}

const pause = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms) })
const stopped = (error: unknown) => error instanceof DOMException && error.name === 'AbortError'

/** Current labels, or null when Gmail no longer has the message. Only this read is ever retried, never a write. */
async function labelsOf(account: MailAccount, id: string, signal?: AbortSignal): Promise<readonly string[] | null> {
  for (let attempt = 0; ; attempt++) {
    try {
      const message = await gmailRequest<{ id: string; labelIds?: string[] }>(account, `/messages/${id}?format=minimal&fields=id,labelIds`, { signal })
      const labels = message?.labelIds ?? []
      if (message?.id !== id || !Array.isArray(labels)) throw new Error('Gmail did not verify the selected message.')
      return labels
    } catch (error) {
      if (!(error instanceof GmailRequestError)) throw error
      if (error.status === 404) return null
      if (attempt >= 2 || !(error.status === 403 || error.status === 429 || (error.status ?? 0) >= 500)) throw error
      await pause(500 * 2 ** attempt)
    }
  }
}

async function readAll(account: MailAccount, ids: readonly string[], signal?: AbortSignal) {
  const found = new Map<string, readonly string[] | null>()
  for (let i = 0; i < ids.length; i += PARALLEL) {
    await Promise.all(ids.slice(i, i + PARALLEL).map(async id => { found.set(id, await labelsOf(account, id, signal)) }))
  }
  return found
}

function unique<T extends { id: string }>(rows: readonly T[]) {
  const byId = new Map<string, T>()
  for (const row of rows) {
    if (!validMailId(row?.id)) throw new Error('Invalid Gmail message ID.')
    byId.set(row.id, row)
  }
  return [...byId.values()]
}

/** Applies one action to exactly these messages. A message counts as done only after Gmail shows the new labels. */
export async function changeMany(account: MailAccount, rows: readonly ActionRow[], action: BulkAction, { signal, onProgress }: Options = {}): Promise<BulkResult> {
  const { check } = gmailGuard(account, signal)
  const targets = unique(rows), groups = new Map<string, { change: Change; ids: string[] }>()
  const done: string[] = [], failed: string[] = []
  for (const row of targets) {
    const change = changeFor(row, action)
    if (!change) { failed.push(row.id); continue }
    const key = JSON.stringify(change), group = groups.get(key) ?? { change, ids: [] }
    group.ids.push(row.id); groups.set(key, group)
  }
  let error: unknown
  for (const { change, ids } of groups.values()) for (let i = 0; i < ids.length; i += BATCH) {
    const chunk = ids.slice(i, i + BATCH)
    if (error) { failed.push(...chunk); continue }
    try {
      check()
      try { await gmailRequest(account, '/messages/batchModify', { method: 'POST', signal, body: { ids: chunk, addLabelIds: change.add, removeLabelIds: change.remove } }) }
      catch (err) {
        if (!(err instanceof GmailRequestError && err.ambiguous)) throw err
        check() // The reply was lost, not necessarily the change. The labels below settle it.
      }
      const now = await readAll(account, chunk, signal)
      check()
      for (const id of chunk) {
        const labels = now.get(id)
        const applied = labels && change.add.every(l => labels.includes(l)) && !change.remove.some(l => labels.includes(l))
        ;(applied ? done : failed).push(id)
      }
    } catch (err) {
      if (stopped(err)) throw err
      error = err; failed.push(...chunk)
    }
    onProgress?.(done.length + failed.length, targets.length)
  }
  return { done, failed, error }
}

/** Every message ID in Trash right now, so that emptying it deletes what was counted and nothing that arrives later. */
export async function listTrash(account: MailAccount, { signal }: Pick<Options, 'signal'> = {}): Promise<{ ids: string[]; more: boolean }> {
  const { check } = gmailGuard(account, signal), ids = new Set<string>(), seen = new Set<string>()
  let cursor: string | undefined
  do {
    const params = new URLSearchParams({ labelIds: 'TRASH', includeSpamTrash: 'true', maxResults: '500', fields: 'messages(id),nextPageToken' })
    if (cursor) params.set('pageToken', cursor)
    const page = await gmailRequest<{ messages?: { id: string }[]; nextPageToken?: string }>(account, `/messages?${params}`, { signal })
    check()
    for (const { id } of page?.messages ?? []) {
      if (!validMailId(id)) throw new Error('Gmail listed an invalid message ID.')
      if (ids.size >= EMPTY_TRASH_LIMIT) return { ids: [...ids], more: true }
      ids.add(id)
    }
    cursor = page?.nextPageToken === undefined ? undefined : mailPageToken(page.nextPageToken)
    if (cursor && seen.has(cursor)) throw new Error('Gmail repeated a page token. Try again.')
    if (cursor) seen.add(cursor)
  } while (cursor)
  return { ids: [...ids], more: false }
}

export type DeleteResult = BulkResult & { readonly kept: readonly string[] }

/** Irreversible. Skips anything that has left Trash since it was chosen, for example a letter restored on another device. */
export async function deleteForever(account: MailAccount, ids: readonly string[], { signal, onProgress }: Options = {}): Promise<DeleteResult> {
  const { check } = gmailGuard(account, signal)
  if (!gmailAuth.canDeleteForever(account)) throw new Error('Google has not granted permission to delete permanently.')
  const targets = unique(ids.map(id => ({ id }))).map(row => row.id)
  const done: string[] = [], failed: string[] = [], kept: string[] = []
  let error: unknown
  for (let i = 0; i < targets.length; i += BATCH) {
    const chunk = targets.slice(i, i + BATCH)
    if (error) { failed.push(...chunk); continue }
    let trashed = chunk
    try {
      const now = await readAll(account, chunk, signal)
      check()
      trashed = chunk.filter(id => now.get(id)?.includes('TRASH'))
      kept.push(...chunk.filter(id => now.get(id) && !trashed.includes(id)))
      done.push(...chunk.filter(id => now.get(id) === null))
      if (trashed.length) {
        try { await gmailRequest(account, '/messages/batchDelete', { method: 'POST', signal, body: { ids: trashed } }) }
        catch (err) {
          if (!(err instanceof GmailRequestError && err.ambiguous)) throw err
          check()
          const after = await readAll(account, trashed, signal)
          const left = trashed.filter(id => after.get(id) !== null)
          done.push(...trashed.filter(id => after.get(id) === null))
          trashed = left
          if (left.length) throw err
        }
        done.push(...trashed)
      }
    } catch (err) {
      if (stopped(err)) throw err
      error = err; failed.push(...trashed)
    }
    onProgress?.(done.length + failed.length + kept.length, targets.length)
  }
  return { done, failed, kept, error }
}
