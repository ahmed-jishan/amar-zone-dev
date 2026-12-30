const { registration } = require('../src/lib/sync/googleProject.cjs')
process.env.NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID = registration.web.clientId
process.env.NEXT_PUBLIC_GOOGLE_ANDROID_CLIENT_ID = registration.android.clientId
const test = require('node:test')
const assert = require('node:assert/strict')
const { BACKUP_STORAGE_KEYS: K, collectBackupPayload, buildBackupEnvelope, parsePortableBackup, restoreBackup, clearDeviceData } = require('@/lib/backup')
const { AutoBackup, autoCopyDevice, expiredCopies } = require('@/lib/sync/auto-backup')
const { openCloudBackup } = require('@/lib/sync/sync-manager')
const { reviewRestore } = require('@/lib/sync/restore-review')
const { DriveError, GDriveAuth } = require('@/lib/sync/gdrive-auth')

const password = 'synthetic backup passphrase', account = 'owner@example.invalid'
const stamp = '2026-11-01T05:20:00.000Z', date = '2026-11-01'
const store = (key, value) => localStorage.setItem(key, JSON.stringify(value))
const persist = (key, state, version = 0) => store(key, { state, version })
const state = key => JSON.parse(localStorage.getItem(key)).state
const wallet = (balance, id = 'default') => ({ id, name: 'Cash', type: 'cash', balance, currency: 'BDT', color: '#10b981', icon: 'c', isDefault: id === 'default' })
const txn = (id, amount = 10) => ({ id, type: 'expense', amount, category: 'food', note: 'বাজার', date, createdAt: stamp, updatedAt: stamp, isRecurring: true, recurringInterval: 'monthly', tags: ['a'], status: 'completed', walletId: 'default', receiptUrl: 'data:,r' })
const emptyMoney = { transactions: [], loans: [], budgets: [], savingsGoals: [], wallets: [wallet(0)], subscriptions: [], insights: [], categoryLimits: [], recurringTemplates: [], assets: [], netWorthHistory: [] }

// One record of every kind, carrying every field its TypeScript type allows.
function everything() {
  const prayerTime = { alertsEnabled: true, azanMode: 'fixed', azanOffsetMinutes: 1, azanFixedTime: '05:00', jamatMode: 'offset', jamatOffsetMinutes: 5, jamatFixedTime: '05:15' }
  return {
    [K.tasks]: { state: { tasks: [{ id: 't', title: 'কাজ', description: 'd', status: 'today', priority: 'critical', category: 'finance', completed: false, dueDate: date, energyLevel: 'low', tags: ['x'],
      subtasks: [{ id: 's', title: 'sub', completed: true, notes: 'n', createdAt: stamp, updatedAt: stamp }], notes: 'n', createdAt: stamp, updatedAt: stamp, completedAt: stamp, resumeStatus: 'inbox', completedDates: [date], recurring: 'daily', habitGoalPerWeek: 5,
      position: 2, timeEstimate: 30, actualTime: 10, sessions: [{ id: 'q', startedAt: stamp, endedAt: stamp, durationSeconds: 60, elapsedMs: 1, runningSince: null, type: 'focus' }],
      reminders: [{ id: 'r', remindAt: stamp, message: 'm', triggered: false, dismissed: true }], mailFollowUp: { lane: 'reply', reminderId: 'r' }, dependencies: [{ taskId: 'z', type: 'blocks' }], goalId: 'g', archivedAt: stamp }],
      focusedTask: null, sortMode: 'manual', viewMode: 'timeline' }, version: 0 },
    [K.money]: { state: { transactions: [txn('x', 250.75)],
      loans: [{ id: 'l', personName: 'রহিম', amount: 5000, initialAmount: 5000, currentBalance: 3500, direction: 'given', date, dueDate: date, note: 'n', settled: false, status: 'active', interestRate: 2, reminderEnabled: true, walletId: 'default', entries: [{ id: 'e', type: 'repaid', amount: 1500, note: 'n', date, balanceAfter: 3500 }] }],
      budgets: [{ month: '2026-11', salary: 40000, budgets: { food: 9000 } }], savingsGoals: [{ id: 'g', title: 'Eid', targetAmount: 9, currentAmount: 3, deadline: date, createdAt: stamp, category: 'c', color: '#111', walletId: 'default' }],
      wallets: [wallet(12345.67), wallet(0, 'bkash')], subscriptions: [{ id: 'u', name: 'Net', amount: 5, category: 'utilities', billingCycle: 'monthly', nextBillingDate: date, status: 'active', note: 'n', walletId: 'default', dayOfMonth: 31, updatedAt: stamp }],
      insights: [{ id: 'i', type: 'tip', title: 't', description: 'd', severity: 'low', date: stamp, read: true }], categoryLimits: [{ category: 'food', monthlyLimit: 5, spent: 1, alertAtPercent: 80, enabled: true }],
      recurringTemplates: [{ id: 'c', type: 'income', amount: 7, category: 'salary', note: 'n', interval: 'weekly', nextDate: date, dayOfMonth: 3, dayOfWeek: 2, status: 'paused', walletId: 'default', tags: ['q'], updatedAt: stamp }],
      assets: [{ id: 'a', name: 'Land', type: 'property', value: 100, purchaseDate: date, note: 'n', color: '#1', icon: 'i' }], netWorthHistory: [{ date, totalAssets: 3, totalLiabilities: 1, netWorth: 2 }] }, version: 0 },
    [K.prayerLogs]: { state: { logs: { [date]: { fajr: { status: 'jamaat', markedAt: 5, note: 'n' } } } }, version: 0 },
    [K.settings]: { state: { theme: 'light', language: 'bn', currency: 'BDT', currency_symbol: '৳', notificationsEnabled: true, calculatorEnabled: true, voiceEnabled: true, notificationCategories: { tasks: true, money: false, prayer: true }, quietHoursEnabled: true, quietHoursStart: '22:00', quietHoursEnd: '07:00' }, version: 1 },
    [K.namazPrefs]: { state: { location: { latitude: 23, longitude: 90, timezone: 'Asia/Dhaka', city: 'Dhaka', addressLines: ['a'], accuracy: 5, source: 'manual', updatedAt: 4 }, calculationMethod: 5, madhab: 'hanafi', remindersEnabled: true, reminderMinutesBefore: 10, autoDetectLocation: false, ramadanMode: true, travelMode: false,
      lifeMode: 'busy', azanEnabled: true, quranReciter: 'husary', prayerTimePreferences: { fajr: prayerTime } }, version: 3 },
    [K.notes]: [{ id: 'n', type: 'image', title: 'ছবি', category: 'work', tags: ['t'], pinned: true, pinnedAt: 1, archivedAt: 2, trashedAt: 3, createdAt: 4, updatedAt: 5, reminderAt: 6, templateId: 'p', accentColor: '#222', linkedNoteIds: ['m'], dataUrl: 'data:image/png;base64,AA', caption: 'c' },
      { id: 'm', type: 'link', title: 'l', category: 'other', tags: [], pinned: false, createdAt: 1, updatedAt: 1, url: 'https://example.invalid', description: 'd' }],
    [K.health]: [{ id: 'b', weightKg: 70, heightCm: 170, bmi: 24.2, category: 'normal', date: 9 }],
    [K.tasbihData]: [{ id: 'z', arabic: 'a', transliteration: 't', bangla: 'b', meaning: 'm', category: 'custom', target: 33, count: 12, isCustom: true }],
    [K.namazDua]: { state: { customDuas: [{ id: 'custom-1', arabic: 'a', transliteration: 't', translation: 'e', translationBn: 'বাংলা', reference: 'r', isCustom: true }], read: { d: true }, favorites: { d: false } }, version: 0 },
    [K.namazQuran]: { state: { bookmarks: [{ surah: 2, ayah: 255 }], savedSurahs: [36], lastRead: { surah: 1, ayah: 1 }, readingMode: true, readingTheme: 'night', autoScroll: true, showTranslation: false, showPronunciation: true }, version: 0 },
    [K.zakat]: { cashInHand: 5000, goldWeight: 7.5 },
    [K.market]: { version: 1, marketId: null, favorites: ['rice-miniket'], basket: { 'rice-miniket': { unit: 'kg', quantity: '5', shopPrice: '72' } } },
    [K.calculator]: { state: { history: [{ id: 'h', expression: '2+2', result: '4', timestamp: 3, pinned: true }], memory: 4, isScientific: true, isBinary: false }, version: 0 },
  }
}
const seed = () => { for (const [key, value] of Object.entries(everything())) store(key, value) }

class MemoryDrive {
  files = new Map(); resumed = []; deleted = []; clock = Date.parse('2026-11-02T00:00:00Z')
  async resume(email) { this.resumed.push(email); return { email } }
  async uploadToAppDataFolder(name, raw) {
    const id = `f${this.files.size + this.deleted.length + 1}`
    this.files.set(id, { raw, file: { id, name, modifiedTime: new Date(this.clock += 1000).toISOString(), size: String(raw.length) } })
    return { id, name }
  }
  async downloadFile(id) { return this.files.get(id).raw }
  async listBackups() { return [...this.files.values()].map(f => f.file) }
  async deleteFile(id) { this.deleted.push(id); this.files.delete(id) }
}
const memoryKeys = () => ({ value: null, async load() { return this.value }, async save(key) { this.value = key }, async clear() { this.value = null } })
async function started() {
  const drive = new MemoryDrive(), keys = memoryKeys(), auto = new AutoBackup(drive, keys)
  seed()
  assert.equal(await auto.turnOn(password, account), true)
  return { drive, keys, auto }
}
const addTransaction = id => { const s = state(K.money); persist(K.money, { ...s, transactions: [txn(id), ...s.transactions] }) }
let network
test.beforeEach(t => {
  localStorage.clear()
  network = t.mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected network call') })
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } })
})

test('every field of every section returns unchanged on a new phone, whichever restore choice is made', async () => {
  for (const strategy of ['replace', 'merge']) {
    localStorage.clear(); seed()
    const file = JSON.parse(JSON.stringify(await buildBackupEnvelope()))
    localStorage.clear()
    persist(K.money, emptyMoney) // What a first launch writes before anyone restores.
    const review = await reviewRestore(file)
    assert.equal(review.fresh, true)
    assert.equal(review.onlyHere, 0)
    await review.confirm(strategy)
    for (const [key, value] of Object.entries(everything())) assert.deepEqual(JSON.parse(localStorage.getItem(key)), value, `${strategy}: ${key}`)
  }
})

test('unreadable shopping or calculator data never blocks saving or restoring money, tasks and notes', async () => {
  seed()
  const file = await buildBackupEnvelope()
  localStorage.setItem(K.market, '{broken'); localStorage.setItem(K.calculator, '{"state":{"history":"bad"},"version":0}')
  const partial = collectBackupPayload()
  assert.equal(partial.market, undefined); assert.equal(partial.calculator, undefined); assert.equal(partial.money.wallets[0].balance, 12345.67)
  assert.equal((await restoreBackup(file.data, { strategy: 'replace' })).success, true)
  assert.deepEqual(JSON.parse(localStorage.getItem(K.market)), everything()[K.market])
})

test('files from the previous app version still open', async () => {
  seed()
  const { market, calculator, ...data } = collectBackupPayload()
  const { computeChecksum } = require('@/lib/backup')
  const old = { schema: 'selfsync-backup', version: '2.2.0', createdAt: stamp, appVersion: '1.2.1', checksumAlgorithm: 'sha256', checksum: await computeChecksum(data), data }
  const opened = await parsePortableBackup(old)
  assert.deepEqual(opened.data, data)
})

test('the review says how many records a replacement removes and how many differ', async () => {
  seed()
  const file = await buildBackupEnvelope()
  const s = state(K.money)
  persist(K.money, { ...s, transactions: [{ ...s.transactions[0], amount: 99 }, txn('only-here')] })
  const review = await reviewRestore(file)
  assert.deepEqual([review.fresh, review.onlyHere, review.different], [false, 1, 1])
})

test('a change is sent once, checked in Drive, readable with only the password, and an unchanged phone sends nothing', async () => {
  const { drive, keys, auto } = await started()
  assert.equal(drive.files.size, 1)
  const [{ raw, file }] = drive.files.values()
  assert.match(file.name, /^selfsync-backup-auto-[a-f0-9]{8}-/)
  assert.equal(autoCopyDevice(file.name), auto.getStatus().device)
  assert.deepEqual((await openCloudBackup(JSON.parse(raw), password)).data, collectBackupPayload())
  await assert.rejects(openCloudBackup(JSON.parse(raw), 'wrong password'), /unlock/)
  assert.ok(!JSON.stringify([...Array(localStorage.length)].map((_, i) => localStorage.getItem(localStorage.key(i)))).includes(password))
  await assert.rejects(crypto.subtle.exportKey('raw', keys.value.key), 'The stored key must not be readable')
  assert.equal(await auto.run(), true)
  assert.equal(drive.files.size, 1)
  addTransaction('new')
  assert.equal(await auto.run(), true)
  assert.equal(drive.files.size, 2)
  const latest = [...drive.files.values()].at(-1).raw
  assert.equal((await openCloudBackup(JSON.parse(latest), password)).data.money.transactions[0].id, 'new')
  const status = auto.getStatus()
  assert.ok(status.verifiedAt); assert.equal(status.unsavedSince, undefined); assert.equal(status.problem, undefined)
  assert.equal(network.mock.callCount(), 0)
})

test('every failure keeps the change marked as unsaved, names the cause, and recovers without repeating finished work', async t => {
  const { drive, keys, auto } = await started()
  addTransaction('later')
  const verified = auto.getStatus().verifiedAt
  const failing = async (problem, method, replacement) => {
    const mock = t.mock.method(drive, method, replacement)
    assert.equal(await auto.run(), false, problem)
    mock.mock.restore()
    const s = auto.getStatus()
    assert.equal(s.problem, problem); assert.ok(s.unsavedSince); assert.equal(s.verifiedAt, verified); assert.equal(s.saving, false)
  }
  await failing('signin', 'resume', async () => { throw new DriveError('x', 'auth') })
  await failing('quota', 'uploadToAppDataFolder', async () => { throw new DriveError('x', 'quota') })
  await failing('failed', 'uploadToAppDataFolder', async () => { throw new Error('timeout') })
  await failing('failed', 'downloadFile', async () => 'damaged')
  assert.deepEqual(drive.deleted, [], 'Nothing is removed until a newer copy is verified')
  navigator.onLine = false
  assert.equal(await auto.run(), false); assert.equal(auto.getStatus().problem, 'offline')
  navigator.onLine = true
  const key = keys.value; keys.value = null
  assert.equal(await auto.run(), false); assert.equal(auto.getStatus().problem, 'password')
  keys.value = key
  const tasks = localStorage.getItem(K.tasks)
  localStorage.setItem(K.tasks, '{"broken')
  assert.equal(await auto.run(), false); assert.equal(auto.getStatus().problem, 'local')
  localStorage.setItem(K.tasks, tasks)
  assert.equal(await auto.run(), true)
  assert.equal(auto.getStatus().problem, undefined); assert.equal(auto.getStatus().unsavedSince, undefined)
})

test('an edit made while a copy is uploading is reported as unsaved and goes into the next copy', async t => {
  const { drive, auto } = await started()
  addTransaction('first')
  const upload = drive.uploadToAppDataFolder.bind(drive)
  const mock = t.mock.method(drive, 'uploadToAppDataFolder', async (...args) => { await new Promise(r => setTimeout(r, 5)); addTransaction('during'); return upload(...args) })
  assert.equal(await auto.run(), true)
  mock.mock.restore()
  assert.ok(auto.getStatus().unsavedSince)
  assert.equal(await auto.run(), true)
  const latest = [...drive.files.values()].at(-1).raw
  assert.ok((await openCloudBackup(JSON.parse(latest), password)).data.money.transactions.some(row => row.id === 'during'))
})

test('an empty new phone never uploads, and turning off mid-upload leaves no state, key or deletion behind', async t => {
  const drive = new MemoryDrive(), keys = memoryKeys(), auto = new AutoBackup(drive, keys)
  persist(K.money, emptyMoney); persist(K.settings, { language: 'bn' }, 1)
  assert.equal(await auto.turnOn(password, account), false)
  assert.equal(drive.files.size, 0); assert.equal(auto.getStatus().problem, undefined)
  seed()
  let release
  t.mock.method(drive, 'resume', () => new Promise(resolve => { release = resolve }))
  const pending = auto.run()
  while (!release) await new Promise(resolve => setImmediate(resolve))
  await auto.turnOff(); clearDeviceData(); release({})
  assert.equal(await pending, false)
  assert.equal(drive.files.size, 0); assert.equal(keys.value, null); assert.equal(localStorage.length, 0)
})

test('cleanup keeps recent, daily and monthly copies of this phone and never selects manual or other copies', () => {
  const day = 86400000, start = Date.parse('2026-12-30T12:00:00Z')
  const own = Array.from({ length: 400 }, (_, i) => ({ id: `o${i}`, name: 'selfsync-backup-auto-aaaaaaaa-x.json', modifiedTime: new Date(start - i * day / 2).toISOString() }))
  const others = [{ id: 'manual', name: 'selfsync-backup-2020-01-01.json', modifiedTime: '2020-01-01T00:00:00Z' }, { id: 'phone', name: 'selfsync-backup-auto-bbbbbbbb-x.json', modifiedTime: '2020-01-01T00:00:00Z' }, { id: 'undated', name: 'selfsync-backup-auto-aaaaaaaa-y.json' }]
  const gone = new Set(expiredCopies([...others, ...own], 'aaaaaaaa', 'o399'))
  for (const id of ['manual', 'phone', 'undated', 'o0', 'o1', 'o2', 'o3', 'o4', 'o399']) assert.ok(!gone.has(id), id)
  const kept = own.filter(f => !gone.has(f.id))
  assert.equal(new Set(kept.map(f => f.modifiedTime.slice(0, 10))).size >= 14, true)
  assert.equal(new Set(kept.map(f => f.modifiedTime.slice(0, 7))).size >= 6, true)
  assert.ok(kept.length <= 26, String(kept.length))
})

test('Android renews the same account without a screen, refuses another account, and asks to sign in when Google has none', async t => {
  const { Capacitor } = require('@capacitor/core')
  t.mock.method(Capacitor, 'isNativePlatform', () => true); t.mock.method(Capacitor, 'getPlatform', () => 'android')
  let email = account, refresh = async () => ({ accessToken: 'synthetic', expires: Math.floor(Date.now() / 1000) + 3000 }), renewals = 0
  const plugin = { initialize: async () => {}, refresh: () => { renewals++; return refresh() }, signOut: async () => {} }
  const drive = new GDriveAuth()
  t.mock.method(drive, 'native', async () => ({ GoogleAuth: plugin }))
  network.mock.mockImplementation(async () => Response.json({ sub: '1', email, email_verified: true }))
  await Promise.all([drive.resume(account), drive.resume(account)])
  assert.equal(renewals, 1); assert.equal(drive.isConnected(), true)
  t.mock.method(Date, 'now', () => new Date().getTime() + 3600_000)
  assert.equal(drive.isConnected(), false)
  refresh = async () => ({ accessToken: 'second', expires: Math.floor(Date.now() / 1000) + 3000 })
  assert.equal(await drive.getValidToken(), 'second', 'An expired grant is renewed inside a long session')
  await drive.disconnect()
  email = 'someone-else@example.invalid'
  await assert.rejects(drive.resume(account), error => error.kind === 'auth' && /different Google account/.test(error.message))
  assert.equal(drive.isConnected(), false)
  refresh = async () => { throw new Error('User not logged in.') }
  await assert.rejects(drive.resume(account), error => error.kind === 'auth')
  refresh = async () => { throw new Error('Google Drive access token refresh failed.') }
  await assert.rejects(drive.resume(account), error => error.kind === undefined, 'A network failure is not a sign-out')
})
