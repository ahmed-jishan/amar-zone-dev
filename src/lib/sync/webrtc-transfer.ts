import Peer, { type DataConnection } from 'peerjs'
import { MAX_TRANSFER_BYTES } from './peer-payload'

const CHUNK_SIZE = 16384
const LEGACY_V2_CHUNK_SIZE = 48000
const TIMEOUT = 60000
type Progress = (bytes: number, total: number) => void

// Fast Transfer needs public signaling and STUN. There is deliberately no TURN relay.
function newPeer() {
  return new Peer('', { debug: 0, config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] } })
}

function connect(peer: Peer, signal: AbortSignal, senderId?: string, ready?: (id: string) => void) {
  return new Promise<DataConnection>((resolve, reject) => {
    let connection: DataConnection | undefined
    const timer = setTimeout(() => fail(new Error('No direct connection. Try optical QR instead.')), TIMEOUT)
    const abort = () => fail(new Error('Transfer canceled.'))
    const closed = () => fail(new Error('The other device disconnected.'))
    const cleanup = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      peer.off('error', fail)
      peer.off('connection', accept)
      peer.off('open', open)
      connection?.off('error', fail)
      connection?.off('close', closed)
      connection?.off('open', connected)
    }
    function fail(error: Error) { cleanup(); reject(error) }
    function connected() { cleanup(); resolve(connection!) }
    function accept(conn: DataConnection) {
      if (connection) { conn.close(); return }
      connection = conn
      conn.on('error', fail)
      conn.on('close', closed)
      if (conn.open) connected()
      else conn.on('open', connected)
    }
    function open(id: string) {
      try {
        if (senderId) accept(peer.connect(senderId, { reliable: true, serialization: 'json' }))
        else ready?.(id)
      } catch { fail(new Error('Could not open a direct connection. Try optical QR.')) }
    }
    peer.on('open', open)
    peer.on('error', fail)
    if (!senderId) peer.on('connection', accept)
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
  })
}

export async function sendFast(raw: string, signal: AbortSignal, ready: (peerId: string) => void, progress: Progress) {
  signal.throwIfAborted()
  const peer = newPeer()
  try {
    const connection = await connect(peer, signal, undefined, ready)
    await sendBackupViaWebRTC(connection, raw, signal, progress)
  } finally { peer.destroy() }
}

export async function receiveFast(peerId: string, signal: AbortSignal, progress: Progress) {
  signal.throwIfAborted()
  const peer = newPeer()
  try {
    const connection = await connect(peer, signal, peerId)
    return await receiveBackupViaWebRTC(connection, signal, progress)
  } finally { peer.destroy() }
}

async function digest(bytes: Uint8Array<ArrayBuffer>) {
  const result = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(result, b => b.toString(16).padStart(2, '0')).join('')
}

type Chunk = { type: 'chunk'; sessionId: string; index: number; total: number; data: string; size: number; checksum: string }

function sendChunk(conn: DataConnection, chunk: Chunk, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => fail(new Error('The other device did not acknowledge a chunk.')), TIMEOUT)
    const cleanup = () => {
      clearTimeout(timer)
      conn.off('data', read)
      conn.off('close', closed)
      conn.off('error', fail)
      signal.removeEventListener('abort', abort)
    }
    const abort = () => fail(new Error('Transfer canceled.'))
    const closed = () => fail(new Error('The other device disconnected.'))
    function fail(error: Error) { cleanup(); reject(error) }
    function read(input: unknown) {
      const msg = input as { type?: string; sessionId?: string; index?: number; ts?: number } | null
      if (msg?.type === 'ping') { conn.send({ type: 'pong', ts: msg.ts }); return }
      if (msg?.sessionId !== chunk.sessionId) return
      if (msg.type === 'transfer-abort') { fail(new Error('The other device canceled the transfer.')); return }
      if (msg.type === 'ack' && msg.index === chunk.index) { cleanup(); resolve() }
    }
    conn.on('data', read)
    conn.on('close', closed)
    conn.on('error', fail)
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    else if (!conn.open) closed()
    else { try { conn.send(chunk) } catch { closed() } }
  })
}

export async function sendBackupViaWebRTC(conn: DataConnection, raw: string, signal: AbortSignal, progress: Progress) {
  signal.throwIfAborted()
  const bytes = new TextEncoder().encode(raw)
  if (!bytes.length || bytes.length > MAX_TRANSFER_BYTES) throw new Error('Unsupported transfer size.')
  const total = Math.ceil(bytes.length / CHUNK_SIZE)
  const sessionId = crypto.randomUUID()
  const checksum = await digest(bytes)
  signal.throwIfAborted()
  conn.send({ type: 'transfer-init', sessionId, totalChunks: total, totalBytes: bytes.length, checksum })
  progress(0, bytes.length)
  for (let index = 0; index < total; index++) {
    signal.throwIfAborted()
    const chunk = bytes.subarray(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE)
    let binary = ''
    for (let i = 0; i < chunk.length; i++) binary += String.fromCharCode(chunk[i])
    await sendChunk(conn, { type: 'chunk', sessionId, index, total, data: btoa(binary), size: chunk.length, checksum: await digest(chunk) }, signal)
    progress(index * CHUNK_SIZE + chunk.length, bytes.length)
  }
  signal.throwIfAborted()
  if (conn.open) conn.send({ type: 'transfer-complete', sessionId })
}

export function receiveBackupViaWebRTC(conn: DataConnection, signal: AbortSignal, progress: Progress) {
  return new Promise<string>((resolve, reject) => {
    let sessionId = '', checksum = '', received = 0, next = 0, total = 0
    let chunkSize = CHUNK_SIZE
    let bytes: Uint8Array<ArrayBuffer> | undefined
    let complete: string | undefined
    let settled = false, checking = false
    let timer = setTimeout(() => fail(new Error('Transfer timed out.')), TIMEOUT)
    const abort = () => fail(new Error('Transfer canceled.'))
    const closed = () => complete === undefined ? fail(new Error('The other device disconnected.')) : finish()
    const cleanup = () => {
      settled = true
      clearTimeout(timer)
      conn.off('data', read)
      conn.off('close', closed)
      conn.off('error', fail)
      signal.removeEventListener('abort', abort)
    }
    function fail(error: Error) { if (!settled) { cleanup(); reject(error) } }
    function finish() {
      if (settled) return
      if (complete === undefined) { fail(new Error('Transfer was incomplete.')); return }
      cleanup(); resolve(complete)
    }
    async function handle(input: unknown) {
      if (!input || typeof input !== 'object' || settled) return
      const msg = input as Record<string, unknown>
      if (msg.type === 'ping') { conn.send({ type: 'pong', ts: msg.ts }); return }
      if (msg.type === 'transfer-init') {
        const size = msg.totalBytes
        if (bytes || typeof size !== 'number' || !Number.isSafeInteger(size) || size < 1 || size > MAX_TRANSFER_BYTES ||
            typeof msg.sessionId !== 'string' || !msg.sessionId || msg.sessionId.length > 128 ||
            typeof msg.checksum !== 'string' || !/^[0-9a-f]{64}$/.test(msg.checksum)) throw new Error('Invalid transfer header.')
        if (msg.totalChunks !== Math.ceil(size / chunkSize)) chunkSize = LEGACY_V2_CHUNK_SIZE
        total = Math.ceil(size / chunkSize)
        if (msg.totalChunks !== total) throw new Error('Invalid transfer chunk count.')
        bytes = new Uint8Array(size); sessionId = msg.sessionId; checksum = msg.checksum
        progress(0, size)
        return
      }
      if (!bytes || msg.sessionId !== sessionId) return
      if (msg.type === 'transfer-complete') { finish(); return }
      if (msg.type === 'transfer-abort') { abort(); return }
      if (msg.type !== 'chunk') return
      if (typeof msg.index !== 'number' || !Number.isSafeInteger(msg.index) || msg.index < 0 || msg.index > next || msg.index >= total || msg.total !== total) throw new Error('Invalid chunk order.')
      if (msg.index === next) {
        const size = Math.min(chunkSize, bytes.length - received)
        if (checking || typeof msg.data !== 'string' || msg.data.length !== 4 * Math.ceil(size / 3) || msg.size !== size) throw new Error('Invalid transfer chunk.')
        checking = true
        const chunk = Uint8Array.from(atob(msg.data), c => c.charCodeAt(0))
        if (chunk.length !== size || await digest(chunk) !== msg.checksum) throw new Error('Chunk verification failed.')
        if (settled) return
        bytes.set(chunk, received); received += size; next++
        if (received === bytes.length) {
          if (await digest(bytes) !== checksum) throw new Error('Transfer verification failed.')
          if (settled) return
          complete = new TextDecoder().decode(bytes)
        }
        checking = false
        progress(received, bytes.length)
        clearTimeout(timer)
        timer = setTimeout(() => complete === undefined ? fail(new Error('Transfer timed out.')) : finish(), TIMEOUT)
      }
      conn.send({ type: 'ack', sessionId, index: msg.index })
    }
    function read(input: unknown) { void handle(input).catch(error => fail(error instanceof Error ? error : new Error('Invalid transfer.'))) }
    conn.on('data', read)
    conn.on('error', fail)
    conn.on('close', closed)
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    else if (!conn.open) closed()
  })
}
