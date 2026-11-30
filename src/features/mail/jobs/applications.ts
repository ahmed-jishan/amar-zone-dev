import type { JobCard, JobEdit, JobObservation, JobStage } from './types'

export type ThreadEdit = JobEdit & { key: string; alarmId?: string }
export type JobBook = { version: 1; generation: string; enabled: boolean; historyId: string | null; lastSync: number | null; rows: JobObservation[]; edits: ThreadEdit[] }
export const threadKey = (row: Pick<JobObservation, 'id' | 'threadId'>) => row.threadId || row.id
const oldest = (a: JobObservation, b: JobObservation) => (a.date ?? -Infinity) - (b.date ?? -Infinity) || a.id.localeCompare(b.id)
const fold = (name: string) => name.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ')
const rank: Record<JobStage, number> = { applied: 0, acknowledged: 1, interview: 2, offer: 3, rejected: 3 }

export function mergeJobRows(book: JobBook, changed: JobObservation[], removed: readonly string[]) {
  const byId = new Map(book.rows.map(row => [row.id, row]))
  for (const row of changed) {
    const old = byId.get(row.id)
    // A user-confirmed event is evidence even when a later metadata scan has less text.
    byId.set(row.id, old?.reason === 'manual' && threadKey(old) === threadKey(row) ? { ...old, sent: row.sent, date: row.date } : row)
  }
  for (const id of removed) byId.delete(id)
  const relevant = new Set(book.edits.filter(e => e.decision === 'track').map(e => e.key))
  for (const row of byId.values()) if (row.decision !== 'ignore') relevant.add(threadKey(row))
  for (const edit of book.edits) if (edit.decision === 'dismiss') relevant.delete(edit.key)
  return Array.from(byId.values()).filter(row => relevant.has(threadKey(row)))
}

export function jobCards(book: JobBook | null): JobCard[] {
  if (!book) return []
  const edits = new Map(book.edits.map(e => [e.key, e])), threads = new Map<string, JobObservation[]>()
  for (const row of book.rows) {
    const key = threadKey(row)
    if (edits.get(key)?.decision === 'dismiss') continue
    const list = threads.get(key)
    if (list) list.push(row); else threads.set(key, [row])
  }
  const pieces = Array.from(threads, ([key, rows]) => {
    rows.sort(oldest)
    return { key, rows, submitted: rows.some(r => r.reason === 'sent-application'),
      company: fold(rows.find(r => r.company)?.company || ''), role: fold(rows.find(r => r.role)?.role || ''),
      ref: fold(rows.find(r => r.reference)?.reference || '') }
  }).sort((a, b) => Number(b.submitted) - Number(a.submitted) || oldest(a.rows[0], b.rows[0]))

  // Start with independent submissions. An ATS receipt on another thread can join only
  // one unambiguous identity, never just a sender/domain, or two competing submissions.
  const groups: typeof pieces[] = [], index = new Map<string, Set<typeof pieces>>()
  for (const piece of pieces) {
    const roleKey = piece.company && piece.role && JSON.stringify(['role', piece.company, piece.role])
    const refKeys = piece.ref ? [piece.company && JSON.stringify(['company-ref',piece.company,piece.ref]), piece.role && JSON.stringify(['role-ref',piece.role,piece.ref])].filter(Boolean) : []
    const refMatches = new Set(refKeys.flatMap(key => [...(index.get(key) ?? [])]))
    const candidates = refMatches.size ? refMatches : roleKey ? index.get(roleKey) : undefined
    const suitable = !piece.submitted && piece.rows.some(r => r.stage !== null) && candidates ? [...candidates].filter(group => {
      if (!piece.rows.some(r => r.decision === 'track') && !group.some(p => p.rows.some(r => r.decision === 'track') || edits.get(p.key)?.decision === 'track')) return false
      if (group.some(p => (p.company && piece.company && p.company !== piece.company) || (p.ref && piece.ref && p.ref !== piece.ref) || (p.role && piece.role && p.role !== piece.role))) return false
      if (piece.ref && group.some(p => p.ref === piece.ref)) return true
      if (!group.some(p => p.submitted) && piece.rows.some(r => r.reason === 'receipt') && group.some(p => p.rows.some(r => r.reason === 'receipt'))) return false
      // A name and role alone do not establish that an application years later is the same one.
      const date = piece.rows[0].date
      return date !== null && group.some(p => p.rows[0].date !== null && Math.abs(p.rows[0].date - date) <= 90 * 86400000)
    }) : []
    const group = suitable.length === 1 ? suitable[0] : []
    if (!group.length) groups.push(group)
    group.push(piece)
    for (const key of [roleKey, ...refKeys]) if (key) {
      const matches = index.get(key) ?? new Set<typeof pieces>(); matches.add(group); index.set(key, matches)
    }
  }

  return groups.map(group => {
    const keys = group.map(p => p.key), overrides = keys.flatMap(k => edits.get(k) ?? [])
    const rows = group.flatMap(p => p.rows).sort(oldest), latest = rows[rows.length - 1]
    const review = !rows.some(r => r.decision === 'track') && !overrides.some(e => e.decision === 'track')
    let stage: JobStage | null = null, reason: JobCard['reason'] = rows.find(r => r.reason)?.reason ?? 'thread'
    const history: JobCard['history'] = []
    for (const row of rows) {
      if (review || !row.stage || (stage && rank[row.stage] < rank[stage]) || row.stage === stage) continue
      stage = row.stage; reason = row.reason ?? 'thread'; history.push({ stage, date: row.date })
    }
    const stageOverride = overrides.find(e => e.stage)?.stage
    if (stageOverride) { stage = stageOverride; reason = 'manual' }
    else if (!stage && overrides.some(e => e.decision === 'track')) { stage = 'applied'; reason = 'manual' }
    if (review && !stageOverride && rows.some(r => r.stage)) reason = 'possible'
    const submitted = rows.find(r => r.stage === 'applied' && r.sent && r.date !== null)
    const messages = [...rows].reverse().map(({id,threadId,sent,date}) => ({id,threadId,sent,date}))
    return { id: keys[0], threadKeys: keys, review, stage, reason, history, messages,
      company: overrides.find(e => e.company !== undefined)?.company ?? (rows.find(r => r.company)?.company || ''),
      role: overrides.find(e => e.role !== undefined)?.role ?? (rows.find(r => r.role)?.role || ''), reference: rows.find(r => r.reference)?.reference || '',
      appliedAt: submitted?.date ?? null, lastReplyAt: messages.find(r => !r.sent && r.date !== null)?.date ?? null,
      latestAt: latest.date, messageId: latest.id, threadId: latest.threadId }
  }).sort((a, b) => (b.latestAt ?? -Infinity) - (a.latestAt ?? -Infinity) || a.id.localeCompare(b.id))
}
