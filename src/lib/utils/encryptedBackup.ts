import { buildBackupEnvelope, parsePortableBackup } from '@/lib/backup/serializer'
import { restoreBackup } from '@/lib/backup/restorer'
import type { BackupEnvelope } from '@/lib/backup/types'

export { BACKUP_STORAGE_KEYS } from '@/lib/backup/types'
export type BackupPayload = BackupEnvelope
export const buildBackupPayload = buildBackupEnvelope

const ITERATIONS = 150000
const encoder = new TextEncoder()
export interface EncryptedBackup {
  v: 1; alg: 'AES-GCM'; kdf: 'PBKDF2'; iterations: number; compressed?: boolean; salt: string; iv: string; ciphertext: string
}
function bytes(text: string) { return Uint8Array.from(atob(text), c => c.charCodeAt(0)) }
function base64(data: Uint8Array) {
  let text = ''
  for (let i = 0; i < data.length; i += 8192) text += String.fromCharCode(...Array.from(data.subarray(i, i + 8192)))
  return btoa(text)
}
function check(v: EncryptedBackup): EncryptedBackup {
  if (v?.v !== 1 || v.alg !== 'AES-GCM' || v.kdf !== 'PBKDF2' || v.iterations !== ITERATIONS ||
      (v.compressed !== undefined && typeof v.compressed !== 'boolean') || typeof v.salt !== 'string' || bytes(v.salt).length !== 16 ||
      typeof v.iv !== 'string' || bytes(v.iv).length !== 12 || typeof v.ciphertext !== 'string' || bytes(v.ciphertext).length < 16) {
    throw new Error('Unsupported encrypted backup format.')
  }
  return v
}
async function derive(passphrase: string, salt: Uint8Array<ArrayBuffer>) {
  if (!passphrase.trim()) throw new Error('Backup password is required.')
  const material = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}
export async function encryptBackup(passphrase: string, input: unknown): Promise<EncryptedBackup> {
  const env = await parsePortableBackup(input)
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await derive(passphrase, salt)
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(JSON.stringify(env)))
  return { v: 1, alg: 'AES-GCM', kdf: 'PBKDF2', iterations: ITERATIONS, salt: base64(salt), iv: base64(iv), ciphertext: base64(new Uint8Array(ct)) }
}
export async function decryptBackup(passphrase: string, encrypted: EncryptedBackup): Promise<BackupEnvelope> {
  const v = check(encrypted)
  if (v.compressed) throw new Error('Open compressed peer transfers in Quick Transfer.')
  const key = await derive(passphrase, bytes(v.salt))
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(v.iv) }, key, bytes(v.ciphertext))
  return parsePortableBackup(JSON.parse(new TextDecoder().decode(plain)))
}
export function serializeEncryptedBackup(v: EncryptedBackup) { return JSON.stringify(check(v)) }
export function parseEncryptedBackup(text: string) { return check(JSON.parse(text)) }

async function restore(input: unknown, strategy: 'merge' | 'replace') {
  const env = await parsePortableBackup(input)
  const result = await restoreBackup(env.data, { strategy })
  if (!result.success) throw new Error(result.error)
  return result.restoredKeys
}
export const mergeBackupPayload = (input: unknown) => restore(input, 'merge')
export const replaceBackupPayload = (input: unknown) => restore(input, 'replace')
