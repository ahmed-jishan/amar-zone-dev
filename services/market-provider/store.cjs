const { createHash, timingSafeEqual } = require('node:crypto')
const { existsSync, mkdirSync } = require('node:fs')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const { EMPTY_SNAPSHOT, publisherEndpoint, verifiedSnapshot, stageSnapshot, describeChanges, snapshotSummary } = require('./snapshot.cjs')

const SCHEMA_VERSION = 1
const APPLICATION_ID = 0x53534d50
const sha256 = value => createHash('sha256').update(value).digest('hex')
const etagFor = body => `"${sha256(body)}"`
const reviewToken = (endpoint, draft) => sha256(JSON.stringify([endpoint, draft.id, draft.base_revision, draft.rights_ref, draft.body]))

function permissionReference(value) {
  const ref = typeof value === 'string' ? value.trim() : ''
  if (ref.length < 3 || ref.length > 160 || /[\x00-\x1f\x7f]/.test(ref)) throw new Error('Record a short approval or permission reference with --rights-ref.')
  return ref
}

function approvalMatches(actual, expected) {
  return typeof actual === 'string' && /^[a-f0-9]{64}$/.test(actual) && timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(expected, 'hex'))
}

function transaction(db, callback) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = callback()
    db.exec('COMMIT')
    return result
  } catch (error) {
    if (db.isTransaction !== false) {
      try { db.exec('ROLLBACK') } catch { /* Preserve the original SQLite error. */ }
    }
    throw error
  }
}

function openDatabase(filename, readOnly = false) {
  const db = new DatabaseSync(filename, { readOnly })
  try {
    db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;')
    if (!readOnly) db.exec('PRAGMA synchronous = FULL;')
    return db
  } catch (error) { db.close(); throw error }
}

function configOf(db) {
  if (db.prepare('PRAGMA application_id').get().application_id !== APPLICATION_ID || db.prepare('PRAGMA user_version').get().user_version !== SCHEMA_VERSION) {
    throw new Error('This is not a supported Market provider database. Initialize a new path with the init command.')
  }
  const endpoint = db.prepare('SELECT endpoint FROM provider_config WHERE id = 1').get()?.endpoint
  if (!endpoint || publisherEndpoint(new URL(endpoint).origin) !== endpoint) throw new Error('Market provider origin is missing or invalid.')
  return endpoint
}

function initializeProvider(filename, origin) {
  const endpoint = publisherEndpoint(origin)
  mkdirSync(path.dirname(path.resolve(filename)), { recursive: true, mode: 0o700 })
  const db = openDatabase(filename)
  try {
    transaction(db, () => {
      const present = db.prepare('PRAGMA application_id').get().application_id
      if (present === APPLICATION_ID) {
        if (configOf(db) !== endpoint) throw new Error('This database is already bound to a different publisher origin.')
        return
      }
      if (present !== 0 || db.prepare('PRAGMA user_version').get().user_version !== 0
        || db.prepare("SELECT 1 FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' LIMIT 1").get()) throw new Error('Refusing to initialize an existing unrelated SQLite database.')
      db.exec(`
        CREATE TABLE provider_config(id INTEGER PRIMARY KEY CHECK (id = 1), endpoint TEXT NOT NULL) STRICT;
        CREATE TABLE drafts(
          id INTEGER PRIMARY KEY, base_revision INTEGER NOT NULL CHECK (base_revision >= 0), staged_at TEXT NOT NULL,
          rights_ref TEXT NOT NULL, mode TEXT NOT NULL CHECK (mode IN ('csv', 'snapshot')), body TEXT NOT NULL
        ) STRICT;
        CREATE TABLE publications(
          id INTEGER PRIMARY KEY, draft_id INTEGER NOT NULL UNIQUE REFERENCES drafts(id),
          published_at TEXT NOT NULL UNIQUE, body TEXT NOT NULL, etag TEXT NOT NULL
        ) STRICT;
        PRAGMA application_id = ${APPLICATION_ID};
        PRAGMA user_version = ${SCHEMA_VERSION};
      `)
      db.prepare('INSERT INTO provider_config(id, endpoint) VALUES (1, ?)').run(endpoint)
    })
    db.exec('PRAGMA journal_mode = WAL;')
    return endpoint
  } finally { db.close() }
}

function openProvider(filename, { readOnly = false } = {}) {
  if (!existsSync(filename)) throw new Error('Market provider database is missing. Run init first.')
  const db = openDatabase(filename, readOnly)
  try {
    const endpoint = configOf(db)
    const latest = db.prepare('SELECT id, draft_id, published_at, body, etag FROM publications ORDER BY id DESC LIMIT 1')
    const byRevision = db.prepare('SELECT id, draft_id, published_at, body, etag FROM publications WHERE id = ?')
    const byDraft = db.prepare('SELECT id, base_revision, staged_at, rights_ref, mode, body FROM drafts WHERE id = ?')
    const publishedDraft = db.prepare('SELECT id FROM publications WHERE draft_id = ?')

    function feedFrom(row) {
      if (!row) return EMPTY_SNAPSHOT
      if (etagFor(row.body) !== row.etag) throw new Error('The stored publication is corrupt.')
      const feed = verifiedSnapshot(JSON.parse(row.body), Date.parse(row.published_at), endpoint)
      if (feed.publishedAt !== row.published_at) throw new Error('The stored publication has a mismatched time.')
      return feed
    }

    function readDraft(id) {
      if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Enter a valid draft ID.')
      const draft = byDraft.get(id)
      if (!draft) throw new Error('Draft not found.')
      return draft
    }

    function requireWrite() {
      if (readOnly) throw new Error('This process may only read the published feed.')
    }

    return {
      endpoint,
      close: () => db.close(),
      readCurrent() {
        const row = latest.get()
        if (!row) return null
        if (etagFor(row.body) !== row.etag) throw new Error('The stored publication is corrupt.')
        return { json: row.body, etag: row.etag }
      },
      status() {
        const row = latest.get()
        const feed = feedFrom(row)
        return { endpoint, revision: row?.id ?? 0, publishedAt: feed.publishedAt, ...snapshotSummary(feed) }
      },
      stage(input, mode, rightsRef, now = Date.now(), { expectedEtag, reuseDraft = false } = {}) {
        requireWrite()
        const ref = permissionReference(rightsRef)
        const write = () => {
          const base = latest.get()
          if (expectedEtag !== undefined && (base?.etag ?? null) !== expectedEtag) throw new Error('The published snapshot changed during collection. Run the collector again.')
          const candidate = stageSnapshot(feedFrom(base), input, mode, now, endpoint)
          const body = JSON.stringify(candidate)
          const baseRevision = base?.id ?? 0
          const summary = snapshotSummary(candidate)
          if (reuseDraft) {
            const duplicate = db.prepare(`SELECT id FROM drafts WHERE base_revision = ? AND rights_ref = ? AND mode = ?
              AND json_remove(body, '$.publishedAt') = json_remove(?, '$.publishedAt') ORDER BY id DESC LIMIT 1`).get(baseRevision, ref, mode, body)
            if (duplicate) return { draftId: duplicate.id, baseRevision, ...summary, reused: true }
          }
          const result = db.prepare('INSERT INTO drafts(base_revision, staged_at, rights_ref, mode, body) VALUES (?,?,?,?,?)')
            .run(baseRevision, candidate.publishedAt, ref, mode, body)
          return { draftId: Number(result.lastInsertRowid), baseRevision, ...summary }
        }
        return reuseDraft || expectedEtag !== undefined ? transaction(db, write) : write()
      },
      review(id) {
        requireWrite()
        const draft = readDraft(id)
        const base = draft.base_revision ? byRevision.get(draft.base_revision) : null
        if (draft.base_revision && !base) throw new Error('This draft is missing its base publication.')
        const candidate = verifiedSnapshot(JSON.parse(draft.body), Date.parse(draft.staged_at), endpoint)
        const activeRevision = latest.get()?.id ?? 0
        const release = publishedDraft.get(id)
        const needsRestage = !release && activeRevision !== draft.base_revision
        return {
          draftId: id, mode: draft.mode, permissionReference: draft.rights_ref, stagedAt: draft.staged_at,
          baseRevision: draft.base_revision, activeRevision, state: release ? 'published' : needsRestage ? 'stale' : 'reviewable',
          publishedRevision: release?.id ?? null, approvalToken: release || needsRestage ? null : reviewToken(endpoint, draft),
          summary: snapshotSummary(candidate), changes: describeChanges(feedFrom(base), candidate),
        }
      },
      publish(id, approval, now = Date.now()) {
        requireWrite()
        return transaction(db, () => {
          const draft = readDraft(id)
          if (publishedDraft.get(id)) throw new Error('This draft has already been published.')
          if (!approvalMatches(approval, reviewToken(endpoint, draft))) throw new Error('The review token does not match. Review the draft before publishing.')
          const active = latest.get()
          if ((active?.id ?? 0) !== draft.base_revision) throw new Error('A newer revision is already public. Stage the input again and review its changes.')
          if (!Number.isFinite(now) || now < Date.parse(draft.staged_at) || (active && now <= Date.parse(active.published_at))) throw new Error('The release clock is not ahead of the previous publication. Check the clock and retry.')
          const candidate = verifiedSnapshot({ ...JSON.parse(draft.body), publishedAt: new Date(now).toISOString() }, now, endpoint)
          const body = JSON.stringify(candidate)
          const result = db.prepare('INSERT INTO publications(draft_id, published_at, body, etag) VALUES (?,?,?,?)')
            .run(id, candidate.publishedAt, body, etagFor(body))
          return { revision: Number(result.lastInsertRowid), publishedAt: candidate.publishedAt, endpoint, ...snapshotSummary(candidate) }
        })
      },
    }
  } catch (error) { db.close(); throw error }
}

module.exports = { initializeProvider, openProvider, permissionReference }
