const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { createHash } = require('node:crypto')
const { BACKUP_STORAGE_KEYS: K, buildBackupEnvelope, collectBackupPayload, computeChecksum } = require('@/lib/backup')
const { SyncManager, openCloudBackup, backUpCurrentAccount } = require('@/lib/sync/sync-manager')
const { encryptData, decryptTransferText, encryptTransferText } = require('@/lib/sync/crypto')
const { buildTransfer, previewTransfer, opticalFrames, OpticalReceiver, handshakePeerId } = require('@/lib/sync/peer-payload')
const { sendBackupViaWebRTC, receiveBackupViaWebRTC } = require('@/lib/sync/webrtc-transfer')
const { compressText, decompressText } = require('@/lib/utils/compress')

const password = 'synthetic transfer passphrase'
const date = '2026-01-03T08:00:00.000Z'
const persist = (key, state, version = 0) => localStorage.setItem(key, JSON.stringify({ state, version }))
const state = key => JSON.parse(localStorage.getItem(key)).state
const store = (key, value) => localStorage.setItem(key, JSON.stringify(value))
const privateNote = name => ({ id: 'local-only', type: 'password', username: `${name}-username`, password: `${name}-password` })

function seed(name) {
  persist(K.settings, { language: 'en', theme: 'light', pinEnabled: true, pinHash: `${name}-pin`, gdriveEmail: `${name}@example.invalid`, syncPassword: `${name}-legacy-password`, lastVerifiedBackupAt: date }, 1)
  persist(K.tasks, { tasks: [{ id: name, title: `Task ${name}` }] })
  persist(K.money, { transactions: [{ id: name, type: 'expense', amount: 12, category: 'test', date }], wallets: [{ id: name, name: 'Wallet', balance: 0 }] })
  persist(K.prayerLogs, { logs: { '2026-01-03': { Fajr: { status: 'onTime' } } } })
  persist(K.namaz, { records: [], settings: { latitude: 1.23456, longitude: 2.34567, calculationMethod: 'fixture' } })
  persist(K.namazPrefs, { location: { latitude: 1.23456, longitude: 2.34567, source: 'device', streetAddress: 'fixture private street' }, calculationMethod: 1, autoDetectLocation: true }, 3)
  store(K.notes, [{ id: name, type: 'text', title: 'Portable note', body: `Body ${name}`, tags: [] }, privateNote(name)])
  store(K.health, [{ id: name, weightKg: 64, heightCm: 165, bmi: 23.5, date: 123, category: 'normal' }])
  store(K.tasbihData, [{ id: name, count: 3, target: 33 }])
  store(K.zakat, { cashInHand: 1234 })
  localStorage.setItem('selfsync-gmail-journal-fixture', `${name}-journal`)
}

function watchWrites(t) {
  const writes = []
  for (const name of ['setItem', 'removeItem', 'clear']) {
    const original = localStorage[name].bind(localStorage)
    t.mock.method(localStorage, name, (...args) => { writes.push([name, args[0]]); return original(...args) })
  }
  return writes
}

class MemoryDrive {
  files = new Map()
  reads = []
  deleted = []
  uploads = 0
  async uploadToAppDataFolder(name, raw) {
    const id = `fixture-file-${++this.uploads}`
    const file = { id, name, modifiedTime: date, size: String(raw.length) }
    this.files.set(id, { file, raw })
    return { ...file }
  }
  async downloadFile(id) {
    this.reads.push(id)
    const item = this.files.get(id)
    if (!item) throw new Error('No such synthetic file')
    return item.raw
  }
  async listBackups() { return [...this.files.values()].reverse().map(item => ({ ...item.file })) }
  async deleteFile(id) { this.deleted.push(id); this.files.delete(id) }
}

function channelPair() {
  const pair = [new EventEmitter(), new EventEmitter()]
  for (const [i, channel] of pair.entries()) {
    channel.open = true
    channel.send = value => queueMicrotask(() => pair[1 - i].emit('data', value))
  }
  return pair
}

test.beforeEach(t => {
  localStorage.clear()
  t.mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected network call in synthetic transfer test') })
})

test('Drive verifies a new generation by its returned ID and restores the selected older copy only after confirmation', async t => {
  const drive = new MemoryDrive(), manager = new SyncManager(drive)
  seed('first')
  const expected = collectBackupPayload()
  const a = await manager.createBackup(password)
  const original = drive.files.get(a.file.id).raw
  assert.ok(Number.isFinite(Date.parse(a.verifiedAt)))
  assert.deepEqual(drive.reads, [a.file.id])
  const portable = await openCloudBackup(JSON.parse(original), password)
  assert.deepEqual(portable.data, expected)
  assert.deepEqual(Object.keys(expected).sort(), ['health', 'money', 'namaz', 'namazExtras', 'notes', 'prefs', 'settings', 'tasks', 'zakat'])
  assert.equal(portable.data.namaz.logs['2026-01-03'].Fajr.status, 'onTime')
  assert.equal(portable.data.namazExtras.tasbihData[0].count, 3)
  assert.doesNotMatch(JSON.stringify(portable), /first-(?:pin|password|username|journal|legacy-password)|@example.invalid|lastVerifiedBackupAt/)
  seed('second')
  const b = await manager.createBackup('different synthetic passphrase')
  assert.notEqual(a.file.id, b.file.id)
  assert.equal(drive.files.get(a.file.id).raw, original)
  assert.deepEqual(drive.reads, [a.file.id, b.file.id])
  const writes = watchWrites(t)
  await assert.rejects(manager.previewBackup(a.file.id, 'wrong-password'), /unlock/)
  const review = await manager.previewBackup(a.file.id, password)
  assert.deepEqual(writes, [])
  assert.equal(state(K.tasks).tasks[0].id, 'second')
  await review.confirm('replace')
  assert.equal(state(K.tasks).tasks[0].id, 'first')
  assert.equal(state(K.settings).pinHash, 'second-pin')
  assert.deepEqual(JSON.parse(localStorage.getItem(K.notes)).map(n => n.id), ['first', 'local-only'])
  assert.equal(JSON.parse(localStorage.getItem(K.notes))[1].password, 'second-password')
  assert.equal(localStorage.getItem('selfsync-gmail-journal-fixture'), 'second-journal')
  await assert.rejects(review.confirm('replace'), /preview/)
  assert.deepEqual(drive.reads.slice(-3), [a.file.id, a.file.id, a.file.id])
})

test('a damaged readback is not reported verified, does not replace the only good generation, and stores no password', async t => {
  const drive = new MemoryDrive(), manager = new SyncManager(drive)
  persist(K.tasks, { tasks: [{ id: 'old', title: 'Original' }] })
  const good = await manager.createBackup(password)
  const previous = drive.files.get(good.file.id).raw
  const writes = watchWrites(t)
  t.mock.method(drive, 'downloadFile', async () => previous)
  await assert.rejects(manager.createBackup(password), /could not be verified/)
  assert.equal(drive.uploads, 2)
  assert.equal(drive.files.get(good.file.id).raw, previous)
  assert.deepEqual(drive.deleted, [])
  assert.deepEqual(writes, [])
  assert.equal(localStorage.getItem(K.settings), null)
})

test('old encrypted Drive v1 restores through the trusted sparse adapter, not raw storage', async t => {
  const drive = new MemoryDrive(), manager = new SyncManager(drive)
  const legacy = { version: 1, createdAt: date, deviceId: 'fixture-source', data: {
    tasks: { state: { tasks: [{ id: 'old-task', title: 'Legacy' }] }, version: 0 },
    namaz: { state: { settings: { latitude: 3.21, longitude: 4.32, calculationMethod: 'old-method' } } },
    settings: { state: { language: 'bn', pinHash: 'source-private', biometricLockEnabled: true, gdriveEmail: 'old@example.invalid' } },
  } }
  const file = await drive.uploadToAppDataFolder('selfsync-backup-old.json', JSON.stringify({ schema: 'amar-zone.cloud-backup', version: 1, encrypted: await encryptData(legacy, password) }))
  seed('destination')
  const writes = watchWrites(t)
  const review = await manager.previewBackup(file.id, password)
  assert.deepEqual(review.modules.sort(), ['namaz', 'settings', 'tasks'])
  assert.equal(review.containsLocation, true)
  assert.deepEqual(writes, [])
  await review.confirm('replace')
  assert.equal(state(K.settings).pinHash, 'destination-pin')
  assert.equal(state(K.settings).language, 'bn')
  assert.equal(state(K.tasks).tasks[0].id, 'old-task')
  assert.equal(state(K.namaz).settings.calculationMethod, 'old-method')
  assert.equal(state(K.namazPrefs).location.streetAddress, 'fixture private street')
  assert.equal(JSON.parse(localStorage.getItem(K.health))[0].id, 'destination')
})

test('connecting and uploading do not mark a device backed up; only verified readback records a time, never a password', async t => {
  const { useSettingsStore } = require('@/features/settings/store/settingsStore')
  persist(K.settings, { language: 'en', gdriveConnected: true, syncPassword: 'old-synthetic-password', lastSyncAt: date })
  await useSettingsStore.persist.rehydrate()
  assert.equal(useSettingsStore.getState().lastVerifiedBackupAt, undefined)
  assert.doesNotMatch(localStorage.getItem(K.settings), /old-synthetic-password|lastSyncAt/)
  useSettingsStore.getState().setGDriveConnected({ email: 'fixture@example.invalid' })
  assert.equal(state(K.settings).lastVerifiedBackupAt, undefined)
  const drive = new MemoryDrive(), manager = new SyncManager(drive), controller = new AbortController()
  let arrived, release
  const reading = new Promise(resolve => { arrived = resolve })
  t.mock.method(drive, 'downloadFile', async id => {
    arrived()
    await new Promise(resolve => { release = resolve })
    return drive.files.get(id).raw
  })
  const creating = backUpCurrentAccount(password, controller.signal, manager)
  await reading
  assert.equal(state(K.settings).lastVerifiedBackupAt, undefined)
  release()
  const result = await creating
  assert.equal(state(K.settings).lastVerifiedBackupAt, result.verifiedAt)
  assert.ok(!localStorage.getItem(K.settings).includes(password))
  useSettingsStore.getState().setGDriveConnected({ email: 'other@example.invalid' })
  assert.equal(state(K.settings).lastVerifiedBackupAt, undefined)
})

test('a changed Drive source or changed device state during confirmation requires a fresh preview', async t => {
  const drive = new MemoryDrive(), manager = new SyncManager(drive)
  seed('source')
  const { file } = await manager.createBackup(password)
  seed('destination')
  const writes = watchWrites(t)
  const sourceReview = await manager.previewBackup(file.id, password)
  const copy = drive.files.get(file.id), raw = copy.raw
  copy.raw = ` ${raw}`
  await assert.rejects(sourceReview.confirm('replace'), /Drive file changed/)
  assert.deepEqual(writes, [])
  copy.raw = raw
  const localReview = await manager.previewBackup(file.id, password)
  let release
  t.mock.method(drive, 'downloadFile', () => new Promise(resolve => { release = () => resolve(raw) }))
  const applying = localReview.confirm('replace')
  await new Promise(resolve => setImmediate(resolve))
  persist(K.tasks, { tasks: [{ id: 'destination', title: 'Edited while confirming' }] })
  writes.length = 0
  release()
  await assert.rejects(applying, /Local data changed/)
  assert.deepEqual(writes, [])
})

test('Drive deletion is selected, separately confirmed, single-use and cancelable before the delete request', async t => {
  const drive = new MemoryDrive(), manager = new SyncManager(drive)
  const first = await drive.uploadToAppDataFolder('first', 'fixture-a')
  const second = await drive.uploadToAppDataFolder('second', 'fixture-b')
  const dismissed = manager.reviewDeletion(first)
  dismissed.cancel()
  await assert.rejects(dismissed.confirm(), /no longer active/)
  const stale = manager.reviewDeletion(second)
  drive.files.get(second.id).file.modifiedTime = '2026-01-04T00:00:00Z'
  await assert.rejects(stale.confirm(), /file changed/)
  const pending = manager.reviewDeletion(first)
  let release
  const held = t.mock.method(drive, 'listBackups', () => new Promise(resolve => { release = () => resolve([first]) }))
  const confirming = pending.confirm()
  await new Promise(resolve => setImmediate(resolve))
  pending.cancel(); release()
  await assert.rejects(confirming, /canceled/)
  held.mock.restore()
  assert.deepEqual(drive.deleted, [])
  const accepted = manager.reviewDeletion(first)
  await accepted.confirm()
  await assert.rejects(accepted.confirm(), /no longer active/)
  assert.deepEqual(drive.deleted, [first.id])
  assert.ok(drive.files.has(second.id))
})

test('Drive history includes paginated current and early v1 filenames with a synthetic transport', async t => {
  const { GDriveAuth } = require('@/lib/sync/gdrive-auth')
  const drive = new GDriveAuth()
  t.mock.method(drive, 'getValidToken', async () => 'synthetic-test-token')
  const seen = []
  t.mock.method(globalThis, 'fetch', async input => {
    const p = new URL(input).searchParams
    assert.equal(p.get('spaces'), 'appDataFolder')
    assert.match(p.get('q'), /selfsync-backup/)
    assert.match(p.get('q'), /amar-zone-backup/)
    seen.push(p.get('pageToken'))
    return Response.json(p.has('pageToken')
      ? { files: [{ id: 'older', name: 'amar-zone-backup-fixture.json' }] }
      : { files: [{ id: 'newer', name: 'selfsync-backup-fixture.json' }], nextPageToken: 'fixture-page-2' })
  })
  assert.deepEqual((await new SyncManager(drive).listBackups()).map(file => file.id), ['newer', 'older'])
  assert.deepEqual(seen, [null, 'fixture-page-2'])
})

for (const wire of ['optical', 'fast']) {
  test(`${wire}: only selected sections traverse the wire; receiving, cancel and stale confirmation never write`, async t => {
    seed('sender')
    const tasks = Array.from({ length: 200 }, (_, i) => ({ id: `t${i}`, title: createHash('sha256').update(`synthetic-task-${i}`).digest('hex') }))
    persist(K.tasks, { tasks })
    const raw = await buildTransfer({ tasks: true, notes: true, prefs: false, money: false, settings: false }, password)
    const { text } = await decryptTransferText(raw, password)
    const wireDocument = JSON.parse(decompressText(text))
    assert.equal(wireDocument.schema, 'selfsync.reviewed-transfer')
    assert.equal(wireDocument.data, undefined, 'old auto-apply receivers must not see a bare backup')
    const data = wireDocument.snapshot.data
    assert.deepEqual(Object.keys(data).sort(), ['notes', 'tasks'])
    assert.deepEqual(data.notes.notes.map(n => n.id), ['sender'])
    seed('receiver')
    const writes = watchWrites(t)
    const controller = new AbortController()
    let received
    if (wire === 'optical') {
      const reader = new OpticalReceiver(), frames = opticalFrames(raw)
      assert.ok(frames.length > 1)
      assert.equal(reader.read(JSON.stringify({ type: 'webrtc-handshake', peerId: 'fixture-peer' })), null)
      for (const part of frames.reverse()) {
        reader.read(part) // repeated camera frame
        received = reader.read(part).raw
      }
    } else {
      const [source, destination] = channelPair()
      const reading = receiveBackupViaWebRTC(destination, controller.signal, () => {})
      await sendBackupViaWebRTC(source, raw, controller.signal, () => {})
      received = await reading
      assert.equal(destination.listenerCount('data'), 0)
      assert.equal(source.listenerCount('data'), 0)
    }
    assert.equal(received, raw)
    const canceled = await previewTransfer(received, password, controller.signal)
    assert.deepEqual(canceled.modules.sort(), ['notes', 'tasks'])
    canceled.cancel()
    await assert.rejects(canceled.confirm('merge'), /canceled/)
    await assert.rejects(previewTransfer(received, 'incorrect-password', controller.signal), /unlock/)
    assert.deepEqual(writes, [])
    const stale = await previewTransfer(received, password)
    persist(K.tasks, { tasks: [{ id: 'receiver', title: 'Changed without changing count' }] })
    writes.length = 0
    await assert.rejects(stale.confirm('replace'), /Local data changed/)
    assert.deepEqual(writes, [])
    const review = await previewTransfer(received, password)
    await review.confirm('merge')
    assert.equal(state(K.tasks).tasks.length, tasks.length + 1)
    assert.equal(state(K.money).wallets[0].id, 'receiver')
    assert.equal(state(K.settings).pinHash, 'receiver-pin')
    assert.equal(JSON.parse(localStorage.getItem(K.notes)).find(n => n.id === 'local-only').password, 'receiver-password')
  })
}

test('unsupported or incomplete input, canceled Fast reception and an empty selection never write', async t => {
  seed('receiver')
  const writes = watchWrites(t)
  await assert.rejects(buildTransfer({ tasks: false }, password), /Select at least one/)
  const optical = new OpticalReceiver()
  assert.equal(optical.read(JSON.stringify({ id: 'fixture', index: 0, total: 1e10, data: 'data' })), null)
  assert.equal(optical.read(JSON.stringify({ id: 'fixture', index: 1, total: 2, data: 'data' })).raw, null)
  assert.equal(optical.read(JSON.stringify({ id: 'other', index: 0, total: 2, data: 'other' })), null)
  assert.equal(handshakePeerId(JSON.stringify({ id: 'optical', index: 0, total: 1, data: 'part' })), null)
  assert.equal(handshakePeerId(JSON.stringify({ type: 'webrtc-handshake', protocolVersion: 3, peerId: 'fixture-peer' })), 'fixture-peer')
  const [sender, receiver] = channelPair(), controller = new AbortController()
  const reading = receiveBackupViaWebRTC(receiver, controller.signal, () => {})
  controller.abort()
  await assert.rejects(reading, /canceled/)
  assert.equal(receiver.listenerCount('data'), 0)
  await assert.rejects(sendBackupViaWebRTC(sender, 'unsent', controller.signal, () => {}))
  const invalid = { schema: 'selfsync-backup', version: '2.1.0', createdAt: date, appVersion: 'fixture', checksumAlgorithm: 'sha256', checksum: '0'.repeat(64), data: { tasks: { tasks: [] } } }
  const raw = await encryptTransferText(compressText(JSON.stringify(invalid)), password)
  await assert.rejects(previewTransfer(raw, password), /checksum/)
  assert.deepEqual(writes, [])
})

test('even an all-sections transfer or an old peer cannot disclose or replace GPS, lock, account or device notification consent', async t => {
  seed('sender')
  persist(K.settings, { theme: 'dark', pinHash: 'sender-pin', notificationsEnabled: true, quietHoursEnabled: false, voiceEnabled: true, gdriveEmail: 'sender@example.invalid' }, 1)
  persist(K.namazPrefs, { ...state(K.namazPrefs), azanEnabled: true, remindersEnabled: true, prayerTimePreferences: { fajr: { alertsEnabled: true, azanOffsetMinutes: 3 } } }, 3)
  store(K.namazNotifications, [{ id: 'sender-alert', prayer: 'Fajr', fireAt: 123 }])
  const raw = await buildTransfer(Object.fromEntries(Object.keys(collectBackupPayload()).map(k => [k, true])), password)
  const { text } = await decryptTransferText(raw, password)
  const sent = JSON.parse(decompressText(text)).snapshot.data
  assert.deepEqual(sent.settings.appSettings, { theme: 'dark' })
  assert.deepEqual(sent.prefs, { calculationMethod: 1, prayerTimePreferences: { fajr: { azanOffsetMinutes: 3 } } })
  assert.doesNotMatch(JSON.stringify(sent), /latitude|longitude|fixture private street|sender-alert|sender-pin|sender-password|sender@example.invalid/)

  // An older peer may transmit a valid, checksummed full snapshot without these exclusions.
  const oldPeer = await encryptTransferText(compressText(JSON.stringify(await buildBackupEnvelope())), password)
  seed('receiver')
  persist(K.settings, { theme: 'light', pinHash: 'receiver-pin', notificationsEnabled: false, quietHoursEnabled: true, voiceEnabled: false, gdriveEmail: 'receiver@example.invalid' }, 1)
  persist(K.namaz, { records: [], settings: { latitude: 10, longitude: 20, calculationMethod: 'local-method' } })
  const location = { latitude: 10, longitude: 20, source: 'manual' }
  persist(K.namazPrefs, { location, autoDetectLocation: false, azanEnabled: false, remindersEnabled: false, calculationMethod: 2, prayerTimePreferences: { fajr: { alertsEnabled: false } } }, 3)
  const alert = [{ id: 'receiver-alert', prayer: 'Fajr', fireAt: 456 }]
  store(K.namazNotifications, alert)
  const writes = watchWrites(t)
  const stale = await previewTransfer(oldPeer, password)
  persist(K.settings, { ...state(K.settings), pinHash: 'changed-receiver-pin' }, 1)
  writes.length = 0
  await assert.rejects(stale.confirm('replace'), /Local data changed/)
  assert.deepEqual(writes, [])
  const review = await previewTransfer(oldPeer, password)
  assert.deepEqual(writes, [])
  await review.confirm('replace')
  assert.deepEqual(state(K.settings), { theme: 'dark', pinHash: 'changed-receiver-pin', notificationsEnabled: false, quietHoursEnabled: true, voiceEnabled: false, gdriveEmail: 'receiver@example.invalid' })
  assert.deepEqual(state(K.namaz).settings, { latitude: 10, longitude: 20, calculationMethod: 'local-method' })
  assert.deepEqual(state(K.namazPrefs).location, location)
  assert.equal(state(K.namazPrefs).autoDetectLocation, false)
  assert.equal(state(K.namazPrefs).azanEnabled, false)
  assert.equal(state(K.namazPrefs).remindersEnabled, false)
  assert.equal(state(K.namazPrefs).prayerTimePreferences.fajr.alertsEnabled, false)
  assert.equal(state(K.namazPrefs).calculationMethod, 1)
  assert.deepEqual(JSON.parse(localStorage.getItem(K.namazNotifications)), alert)
})

test('read-only compatibility for old QR encryption and both supported older snapshot versions', async t => {
  const writes = watchWrites(t)
  for (const version of ['2.0.0', '2.1.0']) {
    const data = { tasks: { tasks: [{ id: 'old-peer', title: 'Saved on an older device' }] } }
    const inner = { schema: 'selfsync-backup', version, createdAt: date, appVersion: '0.1.0', checksumAlgorithm: 'sha256', checksum: await computeChecksum(data), data }
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.slice(0, 16)), 'AES-GCM', false, ['encrypt'])
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(compressText(JSON.stringify(inner))))
    const raw = JSON.stringify({ v: 1, alg: 'AES-GCM', kdf: 'PBKDF2', iterations: 150000, compressed: true, salt: Buffer.alloc(16).toString('base64'), iv: Buffer.from(iv).toString('base64'), ciphertext: Buffer.from(cipher).toString('base64') })
    const review = await previewTransfer(raw, password)
    assert.equal(review.incoming.tasks, 1)
    review.cancel()
  }
  assert.deepEqual(writes, [])
})

test('checksummed 48 KB legacy Fast frames are received without restoring automatically', async t => {
  const [source, receiver] = channelPair()
  const writes = watchWrites(t)
  const bytes = Buffer.from('synthetic bytes '.repeat(4096))
  const digest = data => createHash('sha256').update(data).digest('hex')
  const total = Math.ceil(bytes.length / 48000), sessionId = 'synthetic-v2'
  const receiving = receiveBackupViaWebRTC(receiver, new AbortController().signal, () => {})
  source.send({ type: 'transfer-init', sessionId, totalBytes: bytes.length, totalChunks: total, checksum: digest(bytes) })
  for (let index = 0; index < total; index++) {
    const chunk = bytes.subarray(index * 48000, (index + 1) * 48000)
    const ack = new Promise(resolve => source.once('data', resolve))
    source.send({ type: 'chunk', sessionId, index, total, size: chunk.length, data: chunk.toString('base64'), checksum: digest(chunk) })
    assert.deepEqual(await ack, { type: 'ack', sessionId, index })
  }
  source.send({ type: 'transfer-complete', sessionId })
  assert.equal(await receiving, bytes.toString())
  assert.deepEqual(writes, [])
})
