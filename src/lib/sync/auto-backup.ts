import { buildBackupEnvelope, collectBackupPayload, hasUserRecords, listSnapshots, parsePortableBackup, type BackupEnvelope } from '@/lib/backup'
import { BACKUP_META_KEYS, BACKUP_STORAGE_KEYS } from '@/lib/backup/types'
import { backupKeyStore } from './backup-key'
import { createBackupKey, decryptWithKey, encryptWithKey, type BackupKey } from './crypto'
import { DriveError, gdriveAuth, type GDriveAuth, type GDriveBackupFile } from './gdrive-auth'
import { CLOUD_SCHEMA, cloudEnvelope } from './sync-manager'

// One-way: this device's records go to new encrypted copies in the owner's Drive. Nothing is ever pulled or merged
// without the restore preview, so two phones can never silently overwrite each other's ledger.

const LOOK_EVERY = 15_000
const QUIET_FOR = 10_000
const SAVE_GAP = 2 * 60_000
const RETRY = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000]
const FILE = /^selfsync-backup-auto-([a-f0-9]{8})-.+\.json$/

/** offline/failed retry themselves. signin, password, quota and local need the person. */
export type CloudProblem = 'offline' | 'signin' | 'password' | 'quota' | 'local' | 'failed'
interface Saved {
  version: 1; enabled: boolean; account: string; device: string
  checksum?: string; verifiedAt?: string; unsavedSince?: string; problem?: CloudProblem; detail?: string
}
export interface CloudStatus extends Omit<Saved, 'version' | 'checksum' | 'device'> { saving: boolean; device?: string }

type Drive = Pick<GDriveAuth, 'uploadToAppDataFolder' | 'downloadFile' | 'listBackups' | 'deleteFile' | 'resume'>
type Keys = typeof backupKeyStore

export function autoCopyDevice(name: string) { return FILE.exec(name)?.[1] ?? null }

/** Of this device's automatic copies keep the newest 5, the last one of 14 days, and the last one of 6 months. */
export function expiredCopies(files: readonly GDriveBackupFile[], device: string, current: string): string[] {
  const own = files.filter(file => autoCopyDevice(file.name) === device && Number.isFinite(Date.parse(file.modifiedTime ?? '')))
    .sort((a, b) => Date.parse(b.modifiedTime!) - Date.parse(a.modifiedTime!))
  const keep = new Set([current, ...own.slice(0, 5).map(file => file.id)])
  for (const [length, limit] of [[10, 14], [7, 6]]) {
    const periods = new Set<string>()
    for (const file of own) {
      const period = file.modifiedTime!.slice(0, length)
      if (periods.has(period) || periods.size >= limit) continue
      periods.add(period); keep.add(file.id)
    }
  }
  return own.filter(file => !keep.has(file.id)).map(file => file.id)
}

function problemOf(error: unknown): CloudProblem {
  if (error instanceof DriveError && error.kind !== 'other') return error.kind === 'auth' ? 'signin' : 'quota'
  return offline() ? 'offline' : 'failed'
}
const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false

export class AutoBackup {
  private listeners = new Set<() => void>()
  private saving = false
  private snapshot: CloudStatus | null = null
  private active: Promise<boolean> | null = null
  private generation = 0
  private seen: (string | null)[] | null = null
  private changedAt = 0
  private dirty = true
  private nextTry = 0
  private failures = 0
  private stopWatching: (() => void) | null = null

  constructor(private readonly drive: Drive = gdriveAuth, private readonly keys: Keys = backupKeyStore) {}

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  getStatus = (): CloudStatus => {
    if (!this.snapshot) {
      const { version: _version, checksum: _checksum, ...rest } = this.read() ?? { version: 1 as const, enabled: false, account: '' }
      this.snapshot = { ...rest, saving: this.saving }
    }
    return this.snapshot
  }

  private read(): Saved | null {
    try {
      const value = JSON.parse(localStorage.getItem(BACKUP_META_KEYS.cloudState) ?? 'null')
      return value?.version === 1 && typeof value.account === 'string' && /^[a-f0-9]{8}$/.test(value.device) ? value : null
    } catch { return null }
  }
  private write(patch: Partial<Saved>) {
    const saved = this.read()
    if (saved) try { localStorage.setItem(BACKUP_META_KEYS.cloudState, JSON.stringify({ ...saved, ...patch })) } catch { /* The next check repeats the work. */ }
    this.publish()
  }
  private publish() { this.snapshot = null; for (const listener of this.listeners) listener() }

  /** The password unlocks these copies on any phone. Only a key derived from it stays here. */
  async turnOn(password: string, account: string) {
    if (!account) throw new Error('Connect Google Drive before backing up.')
    const key = await createBackupKey(password)
    await this.keys.save(key)
    const previous = this.read()
    const device = previous?.device ?? Array.from(crypto.getRandomValues(new Uint8Array(4)), b => b.toString(16).padStart(2, '0')).join('')
    ++this.generation
    localStorage.setItem(BACKUP_META_KEYS.cloudState, JSON.stringify({ version: 1, enabled: true, account, device } satisfies Saved))
    this.reset(); this.publish(); this.start()
    await this.active?.catch(() => false)
    return this.run()
  }

  /** Existing copies stay in Drive. */
  async turnOff() {
    ++this.generation
    this.stop()
    this.write({ enabled: false, checksum: undefined, unsavedSince: undefined, problem: undefined, detail: undefined })
    await this.keys.clear().catch(() => { /* Without the enabled flag the key is unused. */ })
  }

  private reset() { this.dirty = true; this.nextTry = 0; this.failures = 0 }

  /** Resolves true only when Drive holds a copy, read back and decrypted, that equals the records on this device. */
  run(): Promise<boolean> {
    this.active ??= this.attempt().finally(() => { this.active = null })
    return this.active
  }

  private look() {
    const now = Object.values(BACKUP_STORAGE_KEYS).map(key => localStorage.getItem(key))
    const changed = !this.seen || now.some((raw, i) => raw !== this.seen![i])
    this.seen = now
    if (changed) { this.dirty = true; this.changedAt = Date.now() }
    return changed
  }

  private async attempt(): Promise<boolean> {
    const saved = this.read(), generation = this.generation
    if (!saved?.enabled) return false
    const current = () => { if (generation !== this.generation) throw new Error('Automatic backup was turned off.') }
    const fail = (problem: CloudProblem, detail?: string) => {
      this.dirty = true
      this.nextTry = Date.now() + RETRY[Math.min(this.failures++, RETRY.length - 1)]
      this.write({ problem, detail, unsavedSince: this.read()?.unsavedSince ?? new Date().toISOString() })
      return false
    }
    let envelope: BackupEnvelope
    try {
      this.look()
      if (listSnapshots().length) return fail('local', 'An unfinished restore needs recovery in File Backup.')
      const payload = collectBackupPayload()
      // A new or erased phone must not add empty copies next to the real ones.
      if (!hasUserRecords(payload)) { this.dirty = false; this.write({ problem: undefined, detail: undefined, unsavedSince: undefined }); return false }
      envelope = await buildBackupEnvelope(payload)
      if (generation !== this.generation) return false
    } catch (error) { return fail('local', error instanceof Error ? error.message : undefined) }

    if (envelope.checksum === saved.checksum) {
      this.dirty = false; this.failures = 0
      this.write({ problem: undefined, detail: undefined, unsavedSince: undefined })
      return true
    }
    if (!saved.unsavedSince) this.write({ unsavedSince: new Date().toISOString() })
    let key: BackupKey | null = null
    try { key = await this.keys.load() } catch { /* Reported below. */ }
    if (generation !== this.generation) return false
    if (!key) return fail('password')
    if (offline()) return fail('offline')

    this.saving = true; this.publish()
    try {
      await this.drive.resume(saved.account)
      const raw = JSON.stringify({ schema: CLOUD_SCHEMA, version: 2, encrypted: await encryptWithKey(envelope, key) })
      current()
      const file = await this.drive.uploadToAppDataFolder(`selfsync-backup-auto-${saved.device}-${envelope.createdAt.replace(/:/g, '-')}.json`, raw)
      if (!file.id) throw new Error('Missing file ID')
      const text = await this.drive.downloadFile(file.id)
      if (text !== raw) throw new Error('Readback did not match')
      const copy = await parsePortableBackup(await decryptWithKey(cloudEnvelope(JSON.parse(text)), key))
      if (copy.checksum !== envelope.checksum) throw new Error('Readback did not match')
      current()
      this.look()
      // An edit made during the upload is a new change, not part of this copy.
      this.dirty = this.changedAt > Date.parse(envelope.createdAt)
      this.failures = 0
      this.nextTry = Date.now() + SAVE_GAP
      this.saving = false
      this.write({ checksum: envelope.checksum, verifiedAt: new Date().toISOString(), problem: undefined, detail: undefined,
        unsavedSince: this.dirty ? new Date().toISOString() : undefined })
      await this.prune(saved.device, file.id, current)
      return true
    } catch (error) {
      if (generation !== this.generation) return false
      return fail(problemOf(error), error instanceof Error ? error.message : undefined)
    } finally { if (this.saving) { this.saving = false; this.publish() } }
  }

  /** Runs only after a newer copy was verified. Manual copies and other phones' copies are never touched. */
  private async prune(device: string, id: string, current: () => void) {
    try {
      for (const old of expiredCopies(await this.drive.listBackups(), device, id)) { current(); await this.drive.deleteFile(old) }
    } catch { /* Old copies are harmless. The next backup tries again. */ }
  }

  start() {
    if (this.stopWatching || typeof document === 'undefined' || !this.read()?.enabled) return
    const attended = (problem?: CloudProblem) => problem === 'signin' || problem === 'password' || problem === 'quota'
    const tick = () => {
      if (document.visibilityState === 'hidden') return
      this.look()
      const now = Date.now()
      if (this.dirty && now - this.changedAt >= QUIET_FOR && now >= this.nextTry) void this.run()
    }
    const visibility = () => {
      if (document.visibilityState === 'hidden') {
        // Leaving the app is the last sure chance to send. Android may stop the page soon after.
        this.look()
        if (this.dirty && !attended(this.read()?.problem)) void this.run()
      } else { if (this.failures) this.nextTry = 0; tick() }
    }
    const online = () => { this.nextTry = 0; tick() }
    const timer = window.setInterval(tick, LOOK_EVERY)
    const first = window.setTimeout(() => { void this.run() }, 4000)
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('online', online)
    this.stopWatching = () => {
      clearInterval(timer); clearTimeout(first)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('online', online)
    }
  }
  stop() { this.stopWatching?.(); this.stopWatching = null }
}

export const autoBackup = new AutoBackup()
