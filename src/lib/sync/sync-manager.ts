import { buildBackupEnvelope, parsePortableBackup } from '@/lib/backup'
import { decryptData, encryptData } from './crypto'
import type { GDriveAuth, GDriveBackupFile } from './gdrive-auth'
import { reviewRestore } from './restore-review'

export const CLOUD_SCHEMA = 'amar-zone.cloud-backup'
type DriveFiles = Pick<GDriveAuth, 'uploadToAppDataFolder' | 'downloadFile' | 'listBackups' | 'deleteFile'>

export function cloudEnvelope(input: unknown) {
  const value = input as { schema?: unknown; version?: unknown; encrypted?: unknown } | null
  if (value?.schema !== CLOUD_SCHEMA || (value.version !== 1 && value.version !== 2) || typeof value.encrypted !== 'string' || !value.encrypted) {
    throw new Error('Not a supported encrypted Drive backup.')
  }
  return value.encrypted
}

export async function openCloudBackup(input: unknown, password: string) {
  const encrypted = cloudEnvelope(input)
  let decrypted: unknown
  try {
    decrypted = await decryptData(encrypted, password)
  } catch {
    throw new Error('Cannot unlock this backup. Check the password and the file.')
  }
  return parsePortableBackup(decrypted)
}

export async function buildEncryptedBackupFile(password: string) {
  if (password.trim().length < 8) throw new Error('Use a backup password of at least 8 characters.')
  const snapshot = await buildBackupEnvelope()
  const encrypted = await encryptData(snapshot, password)
  return {
    name: `selfsync-backup-${snapshot.createdAt.replace(/:/g, '-')}.json`,
    raw: JSON.stringify({ schema: CLOUD_SCHEMA, version: 2, encrypted }),
  }
}

export class SyncManager {
  constructor(private readonly client?: DriveFiles) {}

  // Reading a downloaded file offline does not initialize the OAuth client.
  private async files() { return this.client ?? (await import('./gdrive-auth')).gdriveAuth }

  async createBackup(password: string, signal?: AbortSignal, checkAccount?: () => void) {
    const { name, raw } = await buildEncryptedBackupFile(password)
    signal?.throwIfAborted()
    // A POST is not idempotent. Never retry it automatically or replace an older file.
    const drive = await this.files()
    signal?.throwIfAborted()
    checkAccount?.()
    const file = await drive.uploadToAppDataFolder(name, raw)
    try {
      if (!file.id) throw new Error('Missing file ID')
      const downloaded = await drive.downloadFile(file.id)
      if (downloaded !== raw) throw new Error('Readback did not match')
      await openCloudBackup(JSON.parse(downloaded), password)
    } catch {
      throw new Error('The upload could not be verified. Earlier backups were not replaced. Check Backup History before retrying.')
    }
    signal?.throwIfAborted()
    return { file, verifiedAt: new Date().toISOString() }
  }

  async listBackups() { return (await this.files()).listBackups() }

  async downloadRawBackup(fileId: string) {
    if (!fileId) throw new Error('Select a backup first.')
    const raw = await (await this.files()).downloadFile(fileId)
    try { cloudEnvelope(JSON.parse(raw)) } catch { throw new Error('Not a supported encrypted Drive backup.') }
    return raw
  }

  async previewBackup(fileId: string, password: string, signal?: AbortSignal) {
    const raw = await this.downloadRawBackup(fileId)
    const snapshot = await openCloudBackup(JSON.parse(raw), password)
    return reviewRestore(snapshot, signal, { checkSource: async () => {
      if (await this.downloadRawBackup(fileId) !== raw) throw new Error('This Drive file changed. Open a new preview.')
    } })
  }

  reviewDeletion(file: GDriveBackupFile, signal?: AbortSignal) {
    const { id, name, modifiedTime, size } = file
    let used = false
    let canceled = false
    return {
      cancel() { canceled = true },
      confirm: async () => {
        if (!id || used || canceled || signal?.aborted) throw new Error('This deletion request is no longer active.')
        used = true
        const drive = await this.files()
        const current = (await drive.listBackups()).find(item => item.id === id)
        if (!current || current.name !== name || current.modifiedTime !== modifiedTime || current.size !== size) {
          throw new Error('The file changed or is no longer available. Refresh Backup History.')
        }
        if (canceled || signal?.aborted) throw new Error('Deletion canceled.')
        await drive.deleteFile(id)
      },
    }
  }
}

export const syncManager = new SyncManager()

export async function backUpCurrentAccount(password: string, signal: AbortSignal, manager = syncManager) {
  const { useSettingsStore } = await import('@/features/settings/store/settingsStore')
  const account = useSettingsStore.getState().gdriveEmail
  if (!account || !useSettingsStore.getState().gdriveConnected) throw new Error('Connect Google Drive before backing up.')
  const checkAccount = () => {
    const current = useSettingsStore.getState()
    if (current.gdriveEmail !== account || !current.gdriveConnected) throw new Error('The Drive account changed. Check Backup History.')
  }
  const result = await manager.createBackup(password, signal, checkAccount)
  signal.throwIfAborted()
  checkAccount()
  try { useSettingsStore.getState().update({ lastVerifiedBackupAt: result.verifiedAt }) } catch {
    throw new Error('The Drive copy was verified, but its verification time could not be saved on this device.')
  }
  return result
}
