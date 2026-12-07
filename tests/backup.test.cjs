const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { webcrypto } = require('node:crypto')
const api = require('@/lib/backup')
const enc = require('@/lib/utils/encryptedBackup')
const { repairPersistedMoneyConsistency } = require('@/lib/backup/money-consistency')
const { useLogsStore } = require('@/features/namaz/store/logsStore')

const K = api.BACKUP_STORAGE_KEYS
const date = '2026-11-01', stamp = `${date}T05:20:00.000Z`
const set = (k, value) => localStorage.setItem(k, JSON.stringify(value))
const wrap = (state, version = 0) => ({ state, version })
const get = k => JSON.parse(localStorage.getItem(k))
const storage = () => Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).sort().map(k => [k, localStorage.getItem(k)]))
const marked = (status, markedAt) => ({ status, markedAt })
const note = (id, text = id) => ({ id, type: 'text', title: text, body: text, category: 'other', tags: ['test'], createdAt: 1, updatedAt: 2, pinned: false })
const passwordNote = id => ({ id, type: 'password', title: 'PRIVATE-CREDENTIAL', username: 'PRIVATE-USER', password: 'PRIVATE-PASSWORD', tags: [] })
const txn = (id, amount, kind = 'expense') => ({ id, type: kind, amount, date, createdAt: stamp, status: 'completed', category: 'other', walletId: 'cash', isRecurring: false })
const wallet = balance => ({ id: 'cash', name: 'Cash', balance, type: 'cash', currency: 'BDT', color: '#000', icon: 'cash', isDefault: true })
const history = (netWorth = 20) => ({ date, totalAssets: netWorth, totalLiabilities: 0, netWorth })
const snapshotPrefix = 'selfsync-snapshot-'
const apply = (data, strategy = 'replace', extra) => api.restoreBackup(data, { strategy, ...extra })
async function oldEnvelope(version, data) {
  return { schema: 'selfsync-backup', version, createdAt: stamp, appVersion: '1.0.0', checksumAlgorithm: 'sha256', checksum: await api.computeChecksum(data), data }
}
function writes(t) {
  const calls = []
  for (const key of ['setItem', 'removeItem', 'clear']) {
    const original = localStorage[key].bind(localStorage)
    t.mock.method(localStorage, key, (...args) => { calls.push([key, args[0]]); return original(...args) })
  }
  return calls
}
function seed() {
  set(K.tasks, wrap({ tasks: [{ id: 't', title: 'Test task', priority: 'high', category: 'study', status: 'inbox', completed: false,
    createdAt: stamp, updatedAt: stamp, completedDates: [date], recurring: 'daily', habitGoalPerWeek: 4, position: 1, reminders: [{ id: 'r', remindAt: stamp, triggered: false }],
    sessions: [{ id: 's', type: 'focus', startedAt: stamp, runningSince: stamp, durationSeconds: 10, elapsedMs: 5000 }], dependencies: [],
  }], sortMode: 'priority', viewMode: 'board' }))
  set(K.money, wrap({ transactions: [txn('spent-opening-cash', 100)], wallets: [wallet(0)], loans: [], savingsGoals: [],
    budgets: [{ month: '2026-11', salary: 40, budgets: { food: 10 } }], subscriptions: [], insights: [], categoryLimits: [], recurringTemplates: [],
    assets: [{ id: 'asset', name: 'Asset', type: 'other', value: 20 }], netWorthHistory: [history(), history(23), history(23)] }))
  set(K.namaz, wrap({ records: [{ date, prayers: { Fajr: 'prayed' } }], settings: { latitude: 12, longitude: 92, calculationMethod: 'Karachi' } }))
  useLogsStore.setState({ logs: {} }); useLogsStore.getState().updatePrayer(date, 'Fajr', 'onTime')
  set(K.namazPrefs, wrap({ location: { latitude: 12, longitude: 92, source: 'manual', timezone: 'Asia/Dhaka' }, calculationMethod: 1, madhab: 'hanafi',
    prayerTimePreferences: { fajr: { alertsEnabled: false, azanMode: 'offset', azanOffsetMinutes: 5 } } }, 3))
  set(K.settings, wrap({ language: 'en', theme: 'dark', notificationCategories: { tasks: false, money: true, prayer: false }, quietHoursEnd: '07:15',
    pinEnabled: true, pinHash: 'PRIVATE-PIN', biometricLockEnabled: true, autoLockEnabled: true, gdriveEmail: 'PRIVATE-PROFILE', accessToken: 'PRIVATE-TOKEN', syncPassword: 'PRIVATE-SYNC', lastVerifiedBackupAt: stamp }, 1))
  set(K.tasbihData, [{ id: 'zikr', count: 11, target: 33, arabic: 'text', transliteration: 'zikr', bangla: '' }])
  set(K.namazTasbih, wrap({ items: [{ id: 'old', count: 8, target: 20 }], activeId: 'old' }))
  set(K.namazDua, wrap({ favorites: { dua: true }, read: { dua: true }, customDuas: [] }))
  set(K.namazQuran, wrap({ bookmarks: [{ surah: 2, ayah: 10 }], savedSurahs: [2], lastRead: { surah: 2, ayah: 11 }, readingTheme: 'warm' }))
  set(K.namazNotifications, [{ id: 'fajr-1', prayer: 'fajr', fireAt: Date.parse(stamp) }])
  localStorage.setItem(K.travelCombination, 'dhuhr_asr')
  set(K.notes, [{ ...note('n'), archivedAt: 3, linkedNoteIds: ['public-id', 'private-id'] }, passwordNote('private-id')])
  set(K.health, [{ id: 'bmi', weightKg: 70.5, heightCm: 175, bmi: 23, category: 'normal', date: 100 }])
  set(K.zakat, { cashInHand: 0, goldWeight: 7.5, goldUnit: 'vori', nisabMethod: 'gold' })
  localStorage.setItem('amar-zone-gdrive-token', 'PRIVATE-BEARER')
  localStorage.setItem('selfsync-gmail-op-v1:account:1', 'PRIVATE-JOURNAL')
  localStorage.setItem('another-app', 'untouched')
}
beforeEach(() => localStorage.clear())

test('real prayer store plus every portable module survives JSON and encrypted round trips; valid zero cash is not repaired away', async () => {
  seed()
  const original = storage(), env = await api.buildBackupEnvelope()
  assert.deepEqual(storage(), original)
  const json = api.serializeBackup(env)
  assert.doesNotMatch(json, /PRIVATE-|pinEnabled|biometricLockEnabled|autoLockEnabled|lastVerifiedBackupAt|private-id|accessToken/)
  assert.equal(api.getBackupCounts(env.data).namazRecords, 1, 'the old store and live mark describe the same prayer')
  assert.equal(env.data.namaz.logs[date].Fajr.status, 'onTime')
  assert.equal(env.data.namazExtras.tasbihData[0].count, 11)
  assert.equal(env.data.tasks.tasks[0].habitGoalPerWeek, 4)
  assert.equal(env.data.money.netWorthHistory.length, 3)
  const encrypted = await enc.encryptBackup('fixture-passphrase', env)
  await assert.rejects(enc.decryptBackup('wrong', encrypted))
  const decrypted = await enc.decryptBackup('fixture-passphrase', enc.parseEncryptedBackup(enc.serializeEncryptedBackup(encrypted)))
  assert.deepEqual(decrypted.data, env.data)
  localStorage.clear()
  const staged = await api.parsePortableBackup(JSON.parse(json))
  assert.equal(localStorage.length, 0)
  assert.equal((await apply(staged.data)).success, true)
  assert.deepEqual(api.collectBackupPayload(), env.data)
  assert.equal(get(K.money).state.wallets[0].balance, 0)
  assert.equal(repairPersistedMoneyConsistency(), false)
  assert.equal(get(K.money).state.wallets[0].balance, 0)
  assert.equal(get(K.namazPrefs).version, 3)
  assert.equal(localStorage.getItem(K.travelCombination), 'dhuhr_asr')
  assert.equal(get(K.notes).length, 1)
  assert.equal(get(K.settings).state.pinHash, undefined)
  assert.equal(api.listSnapshots().length, 0)
  await useLogsStore.persist.rehydrate()
  assert.equal(useLogsStore.getState().getCompletionPercentage(date), 20)
})

test('module selection is opt-in; a logs-only export contains neither preferences nor legacy coordinates', async () => {
  seed()
  const single = api.collectBackupPayload({ namaz: true, prefs: false })
  assert.deepEqual(Object.keys(single), ['namaz'])
  assert.equal(single.namaz.logs[date].Fajr.status, 'onTime')
  assert.doesNotMatch(JSON.stringify(single), /longitude|latitude|tasbih|body|location/)
  assert.deepEqual(api.collectBackupPayload({}), {})
  const before = storage()
  const changed = await apply({ notes: { notes: [] }, tasks: { tasks: [] } }, 'replace', { selectedModules: { tasks: true } })
  assert.deepEqual(changed.restoredKeys, [K.tasks])
  assert.equal(localStorage.getItem(K.notes), before[K.notes])
})

for (const strategy of ['replace', 'merge']) test(`${strategy} shields security, account and password entries even from old files or ID collisions`, async () => {
  set(K.settings, wrap({ pinEnabled: true, biometricLockEnabled: true, pinHash: 'own', gdriveEmail: 'own-email', theme: 'dark', lastVerifiedBackupAt: stamp }, 1))
  const privateRow = passwordNote('private')
  set(K.notes, [privateRow, note('old')])
  const file = await oldEnvelope('2.1.0', { settings: { appSettings: { theme: 'light', pinHash: 'foreign', biometricLockEnabled: false,
    pinEnabled: false, gdriveEmail: 'foreign-profile', lastVerifiedBackupAt: 'foreign-history', syncPassword: 'foreign-pass' } },
    notes: { notes: [note('new'), note('private', 'name collision'), passwordNote('source-only'), { ...note('credential'), username: 'hidden' }] } })
  const { data } = await api.parsePortableBackup(file)
  assert.doesNotMatch(JSON.stringify(data), /foreign|source-only|hidden|PRIVATE-/)
  assert.equal((await apply(data, strategy)).success, true)
  assert.deepEqual(get(K.settings), wrap({ pinEnabled: true, biometricLockEnabled: true, pinHash: 'own', gdriveEmail: 'own-email', theme: 'light', lastVerifiedBackupAt: stamp }, 1))
  assert.deepEqual(get(K.notes).find(n => n.id === 'private'), privateRow)
  assert.deepEqual(get(K.notes).map(n => n.id).sort(), (strategy === 'merge' ? ['new', 'old', 'private'] : ['new', 'private']))
})

test('2.0 files, decrypted Drive v1, and basic v1 restore represented fields without erasing newer local fields', async () => {
  seed()
  const before = storage()
  const source = await oldEnvelope('2.0.0', { tasks: { tasks: [] }, money: { loans: [] }, namaz: { records: [] }, settings: { appSettings: { language: 'bn' } }, prefs: { madhab: 'shafi' } })
  assert.equal((await api.validateFullBackup(source)).valid, true)
  const v20 = await api.parsePortableBackup(source)
  assert.equal((await apply(v20.data)).success, true)
  assert.equal(get(K.settings).state.language, 'bn')
  assert.equal(get(K.tasks).state.sortMode, 'priority')
  assert.equal(get(K.money).state.assets[0].id, 'asset')
  assert.equal(get(K.namazPrefs).state.location.timezone, 'Asia/Dhaka')
  for (const k of [K.prayerLogs, K.notes, K.health, K.tasbihData, K.zakat]) assert.equal(localStorage.getItem(k), before[k])
  const oldDrive = { version: 1, createdAt: stamp, deviceId: 'not-portable', data: { settings: wrap({ language: 'en', syncPassword: 'DO-NOT-TRANSFER' }) } }
  assert.equal((await api.parsePortableBackup(oldDrive)).data.settings.appSettings.language, 'en')
  const oldTxn = { id: 'legacy', type: 'income', amount: 20, category: 'salary', date }
  const basic = { _version: 1, _date: stamp, _status: {}, money_transactions: [oldTxn], 'amar-zone-tasks': wrap({ tasks: [] }),
    'namaz_settings': wrap({ calculationMethod: 1 }), 'another-app': 'foreign', 'amar-zone-gdrive-token': 'injected' }
  const staged = await api.parsePortableBackup(basic)
  assert.equal((await apply(staged.data)).success, true)
  assert.deepEqual(get(K.legacyTransactions), [oldTxn])
  assert.equal(get(K.money).state.transactions[0].id, 'legacy')
  assert.equal(get(K.money).state.wallets[0].balance, 0)
  assert.equal(localStorage.getItem('another-app'), 'untouched')
  assert.equal(localStorage.getItem('amar-zone-gdrive-token'), 'PRIVATE-BEARER')
})

test('shipped 2.1 raw extra wrappers and null placeholders use the correct on-disk shape', async () => {
  set(K.tasbihData, [{ id: 'keep', count: 1, target: 10 }]); set(K.namazDua, wrap({ favorites: { keep: true } }))
  const extras = { tasbih: wrap({ items: [{ id: 'old', count: 3, target: 33 }], activeId: 'old' }), duaState: null,
    quranState: wrap({ savedSurahs: [2], bookmarks: [{ surah: 2, ayah: 3 }], lastRead: null }), notifications: null }
  const staged = await api.parsePortableBackup(await oldEnvelope('2.1.0', { namazExtras: extras }))
  assert.equal((await apply(staged.data)).success, true)
  assert.deepEqual(get(K.namazQuran), extras.quranState)
  assert.deepEqual(get(K.namazTasbih), extras.tasbih)
  assert.equal(get(K.namazDua).state.favorites.keep, true)
  assert.equal(get(K.tasbihData)[0].id, 'keep')
})

test('merge preserves latest live mark and destination opening balance while applying only new postings; repeating is idempotent', async () => {
  set(K.money, wrap({ transactions: [txn('expense', 100)], wallets: [wallet(0)], netWorthHistory: [history(), history(30)] }))
  set(K.prayerLogs, wrap({ logs: { [date]: { Fajr: marked('jamaat', 3) } } }))
  const incoming = { money: { transactions: [txn('expense', 100), txn('gift', 20, 'income')], wallets: [wallet(999)], netWorthHistory: [history(), history(23)] },
    namaz: { logs: { [date]: { fajr: marked('late', 1), Asr: marked('onTime', 2) } } } }
  assert.equal((await apply(incoming, 'merge')).success, true)
  assert.equal(get(K.money).state.wallets[0].balance, 20)
  assert.deepEqual(get(K.money).state.netWorthHistory.map(h => h.netWorth), [20, 30, 23])
  assert.deepEqual(get(K.prayerLogs).state.logs[date], { Fajr: marked('jamaat', 3), Asr: marked('onTime', 2) })
  const once = storage()
  assert.equal((await apply(incoming, 'merge')).success, true)
  assert.deepEqual(storage(), once)
})

test('unsupported versions, bad checksums, wrong KDF, corrupt disk and malformed nested collections cause zero writes', async t => {
  set(K.tasks, wrap({ tasks: [note('local')] }))
  const good = await api.buildBackupEnvelope({ tasks: { tasks: [] } }), edits = writes(t)
  for (const doc of [null, [], { ...good, version: '3.0.0' }, { ...good, checksumAlgorithm: 'md5' }, { ...good, checksum: 'a'.repeat(64) },
    { _version: 10, _date: stamp, [K.tasks]: wrap({ tasks: [] }) }, { version: 1, createdAt: stamp, data: { tasks: { other: [] } } },
    { _version: 1, _date: stamp, [K.tasks]: wrap({ tasks: [] }, 99) }, { _version: 1, _date: stamp, unrelated: 'no data' }]) await assert.rejects(api.parsePortableBackup(doc))
  for (const bad of [
    { tasks: { tasks: [null] } }, { tasks: { tasks: [{ id: 't', title: 3 }] } }, { money: { transactions: [txn('bad', '1')] } },
    { tasks: { focusedTask: { id: 't', title: 'Habit', habitGoalPerWeek: 2.5 } } }, { namazExtras: { quranState: { unexpected: [] } } },
    { tasks: { wrongCollection: [] }, money: { wallets: [] } },
    { money: { wallets: [{ id: 'w', name: 'bad', balance: NaN }] } }, { money: { assets: [{ id: 'a', value: {}, name: 'bad' }] } },
    { money: { loans: [{ id: 'a', personName: 'p', currentBalance: 2, date, direction: 'given', entries: [{}] }] } },
    { money: { budgets: [{ month: '2026-01', salary: 1, budgets: { food: '9' } }] } }, { notes: { notes: [{ ...note('n'), tags: 1 }] } },
    { health: {} }, { health: { bmiRecords: [{ id: 'b', bmi: 12, date: 'yesterday' }] } }, { prefs: { location: { latitude: 100, longitude: 0 } } },
    { settings: { appSettings: { notificationCategories: { tasks: 'true' } } } }, { namaz: { logs: { [date]: { Fajr: { status: 'not a mark' } } } } },
    { namazExtras: { tasbihData: [{ id: 'count', count: '7', target: 33 }] } }, { zakat: { goldWeight: '7.5' } }, { unrecognizedModule: [] },
  ]) {
    const payload = { tasks: { tasks: [] }, ...bad }
    assert.equal((await apply(payload)).success, false, JSON.stringify(bad))
    assert.equal((await api.validateFullBackup(await oldEnvelope('2.2.0', payload))).valid, false)
  }
  assert.equal((await apply(good.data, 'cancel')).success, false)
  assert.equal((await apply(good.data, 'replace', { beforeCommit() { throw new Error('stale preview') } })).success, false)
  assert.throws(() => enc.parseEncryptedBackup(JSON.stringify({ v: 1, alg: 'AES-GCM', kdf: 'PBKDF2', iterations: 999999999 })))
  assert.deepEqual(edits, [])
  localStorage.setItem(K.tasks, '{"broken"'); edits.length = 0
  assert.throws(() => api.collectBackupPayload(), /Unreadable/)
  assert.equal((await apply(good.data)).success, false)
  assert.deepEqual(edits, [])
})

test('failure at every store write rolls back exact bytes and removes newly created keys and recovery copies', async t => {
  seed()
  const incoming = await api.buildBackupEnvelope(), source = storage()
  localStorage.clear()
  localStorage.setItem(K.money, ' {"version":0,"state":{"wallets":[]}} ')
  localStorage.setItem(K.notes, JSON.stringify([passwordNote('private-destination')], null, 2))
  localStorage.setItem('unrelated', ' ORIGINAL ')
  const before = storage(), original = localStorage.setItem.bind(localStorage)
  let count = 0, at = -1
  t.mock.method(localStorage, 'setItem', (k, v) => {
    if (!k.startsWith(snapshotPrefix) && ++count === at) throw new Error('Simulated quota at ' + k)
    original(k, v)
  })
  const expectedWrites = Object.keys(source).filter(k => Object.values(K).includes(k)).length
  for (at = 1; at <= expectedWrites; at++) {
    count = 0
    const result = await apply(incoming.data)
    assert.equal(result.success, false, `write ${at}`); assert.equal(result.rolledBack, true, `rollback ${at}`)
    assert.deepEqual(storage(), before, `write ${at} leaves no residue`)
  }
})

test('read errors and snapshot failure (quota or partial snapshot) abort before the first target write', async t => {
  set(K.money, wrap({ wallets: [wallet(0)] }))
  const initial = storage(), original = localStorage.setItem.bind(localStorage), attempted = []
  let truncate = false
  const hook = t.mock.method(localStorage, 'setItem', (k, v) => {
    attempted.push(k)
    if (k.startsWith(snapshotPrefix)) {
      if (truncate) { original(k, v.slice(0, 10)); return }
      throw new DOMException('Storage quota exceeded', 'QuotaExceededError')
    }
    original(k, v)
  })
  for (truncate of [false, true]) {
    const result = await apply({ tasks: { tasks: [] }, money: { wallets: [] } })
    assert.equal(result.success, false); assert.equal(result.rolledBack, false); assert.match(result.error, /complete recovery copy/)
    assert.deepEqual(storage(), initial)
  }
  assert.ok(attempted.every(k => k.startsWith(snapshotPrefix)))
  hook.mock.restore()
  const read = localStorage.getItem.bind(localStorage)
  const blocked = t.mock.method(localStorage, 'getItem', key => { if (key === K.money) throw new Error('storage denied'); return read(key) })
  assert.equal((await apply({ tasks: { tasks: [] }, money: { wallets: [] } })).success, false)
  blocked.mock.restore(); assert.deepEqual(storage(), initial)
})

test('Zakat backup rejects out-of-range draft values before any write and preserves legacy partial drafts', async t => {
  const partial = { marketMode: 'manual', manualSilverPrice: 120 }
  set(K.zakat, partial)
  const edits = writes(t)
  for (const [field, value] of [['goldWeight', -1], ['goldPurity', 0], ['goldPurity', 25], ['bankBalance', Number.MAX_SAFE_INTEGER + 1]]) {
    const data = { tasks: { tasks: [] }, zakat: { [field]: value } }
    const restored = await apply(data)
    assert.equal(restored.success, false)
    assert.equal(restored.error, `Invalid backup field: zakat.${field}`)
    assert.equal((await api.validateFullBackup(await oldEnvelope('2.2.0', data))).valid, false)
  }
  assert.deepEqual(edits, [])
  const update = { goldWeight: 7.5, goldPurity: 22 }
  const staged = await api.parsePortableBackup(await oldEnvelope('2.2.0', { zakat: update }))
  assert.equal((await apply(staged.data)).success, true)
  assert.deepEqual(get(K.zakat), { ...partial, ...update })
})

test('failed rollback is not reported as success: a complete journal remains for verified recovery, keys-only journals are rejected', async t => {
  localStorage.setItem(K.tasks, ' {"state":{"tasks":[]},"version":0} ')
  const before = storage(), original = localStorage.setItem.bind(localStorage)
  let irreversible = false
  const hook = t.mock.method(localStorage, 'setItem', (k, v) => {
    if (k === K.money || (irreversible && k === K.tasks)) { irreversible = true; throw new Error('Storage temporarily unavailable') }
    original(k, v)
  })
  const result = await apply({ tasks: { tasks: [{ id: 't', title: 'New' }] }, money: { wallets: [] } })
  assert.equal(result.success, false); assert.equal(result.rolledBack, false); assert.ok(result.snapshotKey)
  assert.equal(get(result.snapshotKey).data[K.money], null)
  assert.equal(get(result.snapshotKey).data[K.tasks], before[K.tasks])
  hook.mock.restore()
  assert.equal((await apply({ health: { bmiRecords: [] } })).success, false)
  assert.equal(api.rollbackToSnapshot(result.snapshotKey), true); assert.deepEqual(storage(), before)
  const badKey = `${snapshotPrefix}legacy`
  set(badKey, { keys: [K.tasks], data: {}, timestamp: stamp })
  assert.equal(api.rollbackToSnapshot(badKey), false)
  set(badKey, { version: 2, keys: ['another-origin'], data: { 'another-origin': null }, timestamp: stamp })
  assert.equal(api.rollbackToSnapshot(badKey), false)
})

test('a silently altered write with unchanged record count fails byte-level verification and rolls back', async t => {
  const before = storage(), original = localStorage.setItem.bind(localStorage)
  t.mock.method(localStorage, 'setItem', (k, v) => original(k, k === K.money ? v.replace('"balance":0', '"balance":900') : v))
  const result = await apply({ money: { wallets: [wallet(0)] } })
  assert.equal(result.success, false); assert.equal(result.rolledBack, true); assert.deepEqual(storage(), before)
})

test('a size-limited store can trade a shrinking collection for a growing one, or roll back if the final bytes cannot fit', async t => {
  set(K.notes, [note('n', 'retired note '.repeat(400))])
  const original = localStorage.setItem.bind(localStorage)
  let available = Infinity
  t.mock.method(localStorage, 'setItem', (k, v) => {
    const next = { ...storage(), [k]: v }, size = Object.entries(next).reduce((s, [k, v]) => s + k.length + v.length, 0)
    if (k.startsWith(snapshotPrefix)) available = size + 40
    if (size > available) throw new DOMException('Test storage capacity exceeded', 'QuotaExceededError')
    original(k, v)
  })
  const result = await apply({ tasks: { tasks: [{ id: 'large', title: 'new task '.repeat(300) }] }, notes: { notes: [] } })
  assert.equal(result.success, true); assert.equal(get(K.tasks).state.tasks[0].id, 'large'); assert.deepEqual(get(K.notes), [])
  const before = storage()
  const tooLarge = await apply({ tasks: { tasks: [] }, notes: { notes: [note('new', 'oversized '.repeat(1500))] } })
  assert.equal(tooLarge.success, false); assert.equal(tooLarge.rolledBack, true); assert.deepEqual(storage(), before)
})

test('preview is isolated from caller mutation and refuses a stale target including a changed destination-only PIN', async t => {
  const env = await api.buildBackupEnvelope({ tasks: { tasks: [{ id: 'a', title: 'Reviewed' }] }, settings: { appSettings: { language: 'en' } } })
  const pending = api.parsePortableBackup(env)
  env.data.tasks.tasks[0].title = 'Later mutation'
  const reviewed = await pending
  assert.equal(reviewed.data.tasks.tasks[0].title, 'Reviewed')
  assert.equal(await api.verifyChecksum(reviewed), true)
  set(K.settings, wrap({ language: 'bn', pinHash: 'destination-only' }, 1))
  const beforeCommit = api.guardRestorePreview(reviewed.data)
  set(K.settings, wrap({ language: 'bn', pinHash: 'new-local-value' }, 1))
  const edits = writes(t)
  assert.equal((await apply(reviewed.data, 'replace', { beforeCommit })).success, false)
  assert.deepEqual(edits, [])
})

test('old untagged non-password notes round-trip, while private cross-links remain local', async () => {
  const legacyNote = note('old'); delete legacyNote.tags
  set(K.notes, [{ ...legacyNote, linkedNoteIds: ['destination-secret'] }, passwordNote('destination-secret')])
  const file = await api.buildBackupEnvelope()
  assert.equal(file.data.notes.notes[0].id, 'old')
  assert.doesNotMatch(JSON.stringify(file), /destination-secret|PRIVATE/)
  const incoming = { notes: { notes: [legacyNote, { ...note('unrelated'), linkedNoteIds: ['destination-secret'] }] } }
  assert.equal((await apply(incoming)).success, true)
  assert.deepEqual(get(K.notes).find(n => n.id === 'old').linkedNoteIds, ['destination-secret'])
  assert.deepEqual(get(K.notes).find(n => n.id === 'unrelated').linkedNoteIds, [])
})

test('legacy AES-GCM v1 ciphertext can still be decrypted and previewed without applying or inheriting credentials', async t => {
  const salt = new Uint8Array(16), iv = new Uint8Array(12), pass = 'old test key'
  const material = await webcrypto.subtle.importKey('raw', Buffer.from(pass), 'PBKDF2', false, ['deriveKey'])
  const key = await webcrypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 150000 }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt'])
  const legacy = { version: 1, deviceId: 'source', createdAt: stamp, data: { settings: wrap({ theme: 'dark', syncPassword: pass }) } }
  const ct = await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, Buffer.from(JSON.stringify(legacy)))
  const b64 = v => Buffer.from(v).toString('base64'), edits = writes(t)
  const staged = await enc.decryptBackup(pass, { v: 1, alg: 'AES-GCM', kdf: 'PBKDF2', iterations: 150000, salt: b64(salt), iv: b64(iv), ciphertext: b64(ct) })
  assert.deepEqual(staged.data, { settings: { appSettings: { theme: 'dark' } } }); assert.deepEqual(edits, [])
})

test('market preferences and cache are erased with the device but excluded from portable backups', async () => {
  seed()
  localStorage.setItem('selfsync_market_prefs_v1', '{"sentinel":"DEVICE-ONLY-MARKET-PREFS"}')
  localStorage.setItem('selfsync_market_cache_v1', '{"sentinel":"DEVICE-ONLY-MARKET-CACHE"}')
  assert.doesNotMatch(JSON.stringify(await api.buildBackupEnvelope()), /DEVICE-ONLY-MARKET/)
  api.clearDeviceData()
  assert.equal(localStorage.getItem('selfsync_market_prefs_v1'), null)
  assert.equal(localStorage.getItem('selfsync_market_cache_v1'), null)
})

test('device erase targets published app stores, snapshot, identity and mail journals, never unrelated origin data', () => {
  seed()
  for (const k of ['az-zakat-market-cache', 'selfsync-pin-retry-v1', 'selfsync-task-schedule-v1', 'namaz-quran-cache', `${snapshotPrefix}123`, 'selfsync-gmail-senders-v1:sub', 'selfsync-money-skipped-schedule-v1']) localStorage.setItem(k, 'private')
  const foreign = { 'another-app': 'untouched', 'selfsync-unrelated': 'untouched', 'money_other': 'untouched', 'az-unrelated': 'untouched', 'selfsync-gmail-unrelated': 'untouched' }
  for (const [k, v] of Object.entries(foreign)) localStorage.setItem(k, v)
  assert.ok(api.clearDeviceData() > 10)
  assert.deepEqual(storage(), foreign)
})
