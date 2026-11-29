import { BACKUP_SCHEMA_NAME, BACKUP_SCHEMA_VERSION, type BackupEnvelope, type BackupPayload } from './types'
import { collectBackupPayload } from './collector'
import { normalizePayload, object } from './inventory'
import { computeChecksum, legacyData, validateBackup, verifiedEnvelope } from './validator'
import app from '../../../package.json'

export async function buildBackupEnvelope(payload: BackupPayload = collectBackupPayload(), createdAt = new Date().toISOString(), appVersion = app.version): Promise<BackupEnvelope> {
  const data = normalizePayload(payload)
  if (!Object.keys(data).length) throw new Error('No portable data was selected or found.')
  return { schema: BACKUP_SCHEMA_NAME, version: BACKUP_SCHEMA_VERSION, createdAt, appVersion, checksumAlgorithm: 'sha256', checksum: await computeChecksum(data), data }
}

/** Read-only preview boundary for files, decrypted Drive generations and both peer transports. */
export async function parsePortableBackup(input: unknown): Promise<BackupEnvelope> {
  const file = object(input, 'file')
  if ('schema' in file) return verifiedEnvelope(file)
  const stamp = '_version' in file ? file._date : file.createdAt
  if (typeof stamp !== 'string' || !Number.isFinite(Date.parse(stamp))) throw new Error('Missing or invalid backup creation date.')
  return buildBackupEnvelope(legacyData(file), stamp, 'legacy')
}

export function serializeBackup(envelope: BackupEnvelope): string {
  if (!validateBackup(envelope).valid) throw new Error('Invalid backup envelope.')
  if (JSON.stringify(normalizePayload(envelope.data)) !== JSON.stringify(envelope.data)) throw new Error('Only validated portable data can be exported.')
  const { schema, version, createdAt, appVersion, checksum, checksumAlgorithm, data } = envelope
  return JSON.stringify({ schema, version, createdAt, appVersion, checksum, checksumAlgorithm, data }, null, 2)
}
export function deserializeBackup(json: string): BackupEnvelope | null {
  try { const doc = JSON.parse(json); return doc?.schema === BACKUP_SCHEMA_NAME ? doc : null } catch { return null }
}
export function createBackupBlob(envelope: BackupEnvelope) { return new Blob([serializeBackup(envelope)], { type: 'application/json;charset=utf-8' }) }
export function getBackupFileSize(envelope: BackupEnvelope) { return createBackupBlob(envelope).size }
export async function downloadBackupFile(envelope: BackupEnvelope, filename?: string) {
  const { saveTextFile } = await import('@/lib/native/fileSave')
  await saveTextFile(filename ?? `selfsync-backup-${envelope.createdAt.replace(/[:.]/g, '-')}.json`, serializeBackup(envelope), 'application/json;charset=utf-8')
}
export async function readBackupFile(file: File): Promise<string> {
  if (file.size > 64 * 1024 * 1024) throw new Error('Backup file exceeds the 64 MiB limit.')
  return file.text()
}
