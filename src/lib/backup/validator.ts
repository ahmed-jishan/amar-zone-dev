import { BACKUP_SCHEMA_NAME, BACKUP_SCHEMA_VERSION, READABLE_VERSIONS, type BackupEnvelope, type BackupPayload, type ValidationResult } from './types'
import { has, inventory, isObject, normalizePayload, object, unwrap, type Fields } from './inventory'

function result(error?: string, version: string | null = null): ValidationResult {
  return { valid: !error, version, warnings: [], errors: error ? [{ code: 'INVALID_BACKUP', message: error }] : [] }
}
export function validateBackup(data: unknown): ValidationResult {
  if (!isObject(data) || data.schema !== BACKUP_SCHEMA_NAME) return result('Not a SelfSync backup envelope.')
  if (typeof data.version !== 'string' || !(READABLE_VERSIONS as readonly string[]).includes(data.version)) return result('Unsupported backup version.')
  if (data.checksumAlgorithm !== 'sha256' || typeof data.checksum !== 'string' || !/^[a-f0-9]{64}$/.test(data.checksum)) return result('Missing or unsupported backup checksum.')
  if (typeof data.createdAt !== 'string' || !Number.isFinite(Date.parse(data.createdAt)) || typeof data.appVersion !== 'string' || !isObject(data.data)) return result('Invalid backup metadata or payload.')
  return result(undefined, data.version)
}
export async function computeChecksum(payload: unknown): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)))
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
}
export async function verifyChecksum(envelope: BackupEnvelope) { return (await computeChecksum(envelope.data)) === envelope.checksum }

export function validateBackupData(data: unknown): ValidationResult {
  try {
    if (!Object.keys(normalizePayload(data)).length) return result('No supported portable data in this backup.')
    return result(undefined, BACKUP_SCHEMA_VERSION)
  } catch (e) { return result(e instanceof Error ? e.message : 'Invalid backup data.') }
}

// v2.1 captured three Zustand extras verbatim (including their wrappers) and represented missing extras by null.
export function envelopeData(env: BackupEnvelope): BackupPayload {
  if ((env.version !== '2.0.0' && env.version !== '2.1.0') || !has(object(env.data, 'data'), 'namazExtras')) return normalizePayload(env.data)
  const extras = { ...object(env.data.namazExtras, 'namazExtras') }
  for (const b of inventory.filter(b => b.module === 'namazExtras' && b.field)) {
    const field = b.field!
    if (extras[field] === null) delete extras[field]
    else if (has(extras, field) && b.version !== undefined) extras[field] = unwrap(b, extras[field])
  }
  return normalizePayload({ ...env.data, namazExtras: extras })
}

export async function verifiedEnvelope(input: unknown): Promise<BackupEnvelope> {
  const metadata = validateBackup(input)
  if (!metadata.valid) throw new Error(metadata.errors[0].message)
  const env = input as BackupEnvelope
  // Capture both the projection and the bytes to hash before yielding to Web Crypto.
  const { schema, createdAt, appVersion, checksum, checksumAlgorithm } = env
  const data = envelopeData(env)
  if (!Object.keys(data).length) throw new Error('No supported portable data in this backup.')
  const normalized = JSON.stringify(data) !== JSON.stringify(env.data)
  if ((await computeChecksum(env.data)) !== checksum) throw new Error('Backup checksum mismatch. The file was changed or damaged.')
  return { schema, version: BACKUP_SCHEMA_VERSION, createdAt, appVersion, checksumAlgorithm, checksum: normalized ? await computeChecksum(data) : checksum, data }
}
export async function validateFullBackup(input: unknown): Promise<ValidationResult> {
  const version = isObject(input) && typeof input.version === 'string' ? input.version : null
  try {
    await verifiedEnvelope(input)
    return result(undefined, version)
  } catch (e) { return result(e instanceof Error ? e.message : 'Cannot validate this backup.', version) }
}

// Basic JSON and decrypted Drive v1 both contained persisted stores, but used different field names.
export function legacyData(file: Fields): BackupPayload {
  const basic = has(file, '_version')
  if (basic ? file._version !== 1 : file.version !== 1) throw new Error('Unsupported legacy backup version.')
  const source = basic ? file : object(file.data, 'data')
  const raw: Fields = {}
  for (const [key, module, aliases] of [
    ['tasks', 'tasks', ['selfsync-tasks', 'amar-zone-tasks']], ['money', 'money', ['selfsync-money-v2', 'amar-zone-money-v2']],
    ['namaz', 'namaz', ['selfsync-namaz', 'amar-zone-namaz']], ['settings', 'settings', ['selfsync-settings', 'amar-zone-settings']],
    ['namazPrefs', 'prefs', ['namaz-settings', 'namaz_settings']],
  ] as const) {
    const field = basic ? aliases.find(k => has(source, k)) : has(source, key) ? key : undefined
    if (!field) continue
    const binding = inventory.find(b => b.module === module)!
    if (!basic && !has(object(source[field], field), 'state')) throw new Error(`Missing persisted state: ${field}`)
    const state = unwrap(binding, source[field])
    raw[module] = module === 'settings' ? { appSettings: state } : state
  }
  if (basic) {
    const money = { ...object(raw.money ?? {}, 'money') }
    if (has(source, 'money_transactions')) {
      money.legacyTransactions = source.money_transactions
      if (!has(money, 'transactions') && Array.isArray(source.money_transactions)) money.transactions = source.money_transactions.map(v => {
        const t = object(v, 'money_transactions'); return { createdAt: t.date, status: 'completed', isRecurring: false, ...t }
      })
    }
    if (has(source, 'money_loans')) {
      money.legacyLoans = source.money_loans
      if (!has(money, 'loans') && Array.isArray(source.money_loans)) money.loans = source.money_loans.map(v => {
        const l = object(v, 'money_loans'); return { amount: l.initialAmount, status: l.settled ? 'settled' : 'active', reminderEnabled: false, ...l }
      })
    }
    if (Object.keys(money).length) raw.money = money
  }
  return normalizePayload(raw)
}
