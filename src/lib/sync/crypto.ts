const TEXT_ENCODER = new TextEncoder()
const TEXT_DECODER = new TextDecoder()

const PBKDF2_ITERATIONS = 100000
const SALT_BYTES = 16
const IV_BYTES = 12
const TRANSFER_ITERATIONS = 150000

export type EncryptedData = {
  v: 1
  alg: 'AES-GCM'
  kdf: 'PBKDF2-SHA256'
  iterations: number
  salt: string
  iv: string
  ciphertext: string
}

export async function encryptData(data: unknown, password: string): Promise<string> {
  const payload: EncryptedData = { ...await seal(JSON.stringify(data), password, PBKDF2_ITERATIONS), kdf: 'PBKDF2-SHA256' }
  return toBase64(TEXT_ENCODER.encode(JSON.stringify(payload)))
}

// Automatic backups run without asking for the password again. The device keeps only this non-extractable key;
// the file format is unchanged, so the password alone still opens the copy on any phone.
export type BackupKey = { key: CryptoKey; salt: Uint8Array; iterations: number }
const DEVICE_KEY_ITERATIONS = 600000

export async function createBackupKey(password: string): Promise<BackupKey> {
  if (password.trim().length < 8) throw new Error('Use a backup password of at least 8 characters.')
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES))
  return { key: await deriveKey(password, salt, DEVICE_KEY_ITERATIONS), salt, iterations: DEVICE_KEY_ITERATIONS }
}

export async function encryptWithKey(data: unknown, { key, salt, iterations }: BackupKey): Promise<string> {
  const payload: EncryptedData = { ...await sealWith(JSON.stringify(data), key, salt, iterations), kdf: 'PBKDF2-SHA256' }
  return toBase64(TEXT_ENCODER.encode(JSON.stringify(payload)))
}

export async function decryptWithKey(encryptedBase64: string, { key }: BackupKey): Promise<unknown> {
  const envelope = JSON.parse(TEXT_DECODER.decode(fromBase64(encryptedBase64))) as EncryptedData
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: toArrayBuffer(fromBase64(envelope.iv)) }, key, toArrayBuffer(fromBase64(envelope.ciphertext)))
  return JSON.parse(TEXT_DECODER.decode(plain))
}

export async function decryptData<T = unknown>(encryptedBase64: string, password: string): Promise<T> {
  const envelope = JSON.parse(TEXT_DECODER.decode(fromBase64(encryptedBase64))) as EncryptedData
  if (envelope?.kdf !== 'PBKDF2-SHA256') throw new Error('Unsupported encrypted backup format')
  return JSON.parse(await unseal(envelope, password, false)) as T
}

// Keep the shipped QR/Fast wire format, including read-only support for old transfer keys.
type TransferCiphertext = Omit<EncryptedData, 'kdf'> & { kdf: 'PBKDF2'; compressed?: boolean }

export async function encryptTransferText(compressed: string, password: string) {
  return JSON.stringify({ ...await seal(compressed, password, TRANSFER_ITERATIONS), kdf: 'PBKDF2', compressed: true })
}

export async function decryptTransferText(raw: string, password: string) {
  const envelope = JSON.parse(raw) as TransferCiphertext
  if (envelope?.kdf !== 'PBKDF2') throw new Error('Not an encrypted transfer.')
  return { text: await unseal(envelope, password, true), compressed: envelope.compressed === true }
}

async function seal(text: string, password: string, iterations: number) {
  if (!password.trim()) throw new Error('A password is required.')
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES))
  return sealWith(text, await deriveKey(password, salt, iterations), salt, iterations)
}

async function sealWith(text: string, key: CryptoKey, salt: Uint8Array, iterations: number) {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, TEXT_ENCODER.encode(text))
  return { v: 1, alg: 'AES-GCM', iterations, salt: toBase64(salt), iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(ciphertext)) } as const
}

async function unseal(envelope: EncryptedData | TransferCiphertext, password: string, allowLegacyKey: boolean) {
  if (!password.trim() || envelope.v !== 1 || envelope.alg !== 'AES-GCM' || !Number.isSafeInteger(envelope.iterations) || envelope.iterations < 1 || envelope.iterations > 1000000) {
    throw new Error('Invalid encrypted backup parameters.')
  }
  const iv = fromBase64(envelope.iv)
  const salt = fromBase64(envelope.salt)
  if (iv.length !== IV_BYTES || salt.length !== SALT_BYTES) throw new Error('Invalid encrypted backup parameters.')
  const params = { name: 'AES-GCM', iv: toArrayBuffer(iv) }
  const ciphertext = toArrayBuffer(fromBase64(envelope.ciphertext))
  const key = await deriveKey(password, salt, envelope.iterations)
  try {
    return TEXT_DECODER.decode(await crypto.subtle.decrypt(params, key, ciphertext))
  } catch (error) {
    if (!allowLegacyKey) throw error
    const legacyKey = await crypto.subtle.importKey('raw', TEXT_ENCODER.encode(password.padEnd(16, ' ').slice(0, 16)), 'AES-GCM', false, ['decrypt'])
    return TEXT_DECODER.decode(await crypto.subtle.decrypt(params, legacyKey, ciphertext))
  }
}

async function deriveKey(password: string, salt: Uint8Array, iterations = PBKDF2_ITERATIONS): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(TEXT_ENCODER.encode(password)),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  )

  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: toArrayBuffer(salt), iterations, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte)
  })
  return btoa(binary)
}

function fromBase64(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}
