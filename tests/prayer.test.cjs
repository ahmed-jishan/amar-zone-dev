const { test } = require('node:test')
const assert = require('node:assert/strict')
const { CalculationMethod, Coordinates, PrayerTimes, Madhab } = require('adhan')
const { PRAYER_NAMES } = require('@/features/namaz/constants/prayerNames')
const { NAMAZ_STORAGE_KEYS } = require('@/features/namaz/constants/storageKeys')
const { calculatePrayerDay, calculatePrayerDays, prayerScheduleFor } = require('@/features/namaz/utils/prayerTimesApi')
const { shiftDateKey, zonedDateKey } = require('@/features/namaz/utils/dateHelpers')
const { getNextPrayer, buildPrayerWindows, buildPrayerDate } = require('@/features/namaz/utils/prayerSchedule')
const { prayerOverview } = require('@/features/namaz/utils/prayerOverview')
const { computeIftarSehriTimes } = require('@/features/namaz/modes/ramadan')
const { computePrayerTimeConfig } = require('@/features/namaz/utils/azanJamatConfig')
const { useLogsStore, getCompletedPrayerCount, getPrayerStatusFromLog } = require('@/features/namaz/store/logsStore')
const { usePrefsStore, DEFAULT_PRAYER_TIME_PREFERENCES } = require('@/features/namaz/store/prefsStore')
const { buildPrayerAlerts } = require('@/features/namaz/utils/notificationManager')
const { isWithinQuietHours, ownedNotificationIds } = require('@/lib/native/notifications')
const { createPrayerAlarmReconciler } = require('@/lib/native/azan')
const { QuranReader } = require('@/features/namaz/services/quranPlayerService')
const { refreshPrayerLocation } = require('@/features/namaz/hooks/useLocationSync')
const { formatDevicePrayerAddress, selectPrayerAddress } = require('@/lib/native/location')
const { formatPrayerTime12h } = require('@/features/namaz/utils/prayerSchedule')
const { fetchSurahAyahs } = require('@/features/namaz/utils/quranApi')
const { SURAHS } = require('@/features/namaz/data/surahs')
const { isLoggableDay, prayerMonthWeeks, shiftPrayerMonth, formatPrayerDay } = require('@/features/namaz/components/CalendarView/prayerDates')
const { buildPrayerInsights } = require('@/features/namaz/utils/analyticsHelpers')

const input = { latitude: 23.81, longitude: 90.41, timezone: 'Asia/Dhaka', date: '2026-11-17', method: 5, madhab: 'shafi' }
const options = { enabled: true, azanEnabled: true, remindersEnabled: true, reminderMinutesBefore: 10,
  quietHoursEnabled: false, quietHoursStart: '22:00', quietHoursEnd: '07:00', preferences: DEFAULT_PRAYER_TIME_PREFERENCES, language: 'en' }
const minute = 60_000
const epoch = s => Date.parse(s)
const delayed = () => {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

test('offline day uses all five saved picker IDs and both Asr schools, with no API or cache', t => {
  const network = t.mock.method(globalThis, 'fetch', () => { throw Error('No network') })
  const methods = ['MuslimWorldLeague', 'NorthAmerica', 'Egyptian', 'UmmAlQura', 'Karachi']
  for (const [i, method] of methods.entries()) {
    let shafi
    for (const madhab of ['shafi', 'hanafi']) {
      const params = CalculationMethod[method]()
      params.madhab = madhab === 'shafi' ? Madhab.Shafi : Madhab.Hanafi
      const ref = new PrayerTimes(new Coordinates(input.latitude, input.longitude), new Date(2026, 10, 17, 12), params)
      const day = calculatePrayerDay({ ...input, method: i + 1, madhab })
      for (const name of PRAYER_NAMES) assert.equal(day.timings[name].timestamp, ref[name].toISOString(), `${method}/${madhab}/${name}`)
      assert.equal(day.date, input.date)
      if (madhab === 'shafi') shafi = ref.asr
      else assert.ok(ref.asr > shafi)
    }
  }
  assert.equal(network.mock.callCount(), 0)
})

test('Umm al-Qura uses its Ramadan night interval; iftar countdown measures absolute instants', () => {
  const ordinary = calculatePrayerDay({ ...input, method: 4 })
  const ramadan = calculatePrayerDay({ ...input, date: '2026-03-15', method: 4 })
  for (const [day, minutes] of [[ordinary, 90], [ramadan, 120]]) {
    assert.equal((epoch(day.timings.isha.timestamp) - epoch(day.timings.maghrib.timestamp)) / minute, minutes)
    const sunset = epoch(day.timings.maghrib.timestamp)
    assert.equal(computeIftarSehriTimes(day, sunset - 26_450).iftarRemaining, 26_450)
    assert.equal(computeIftarSehriTimes(day, sunset).iftarRemaining, 0)
  }
})

test('manual zone follows local dates across spring/fall DST and the political date line', () => {
  const ny = { ...input, latitude: 40.71, longitude: -74, timezone: 'America/New_York', method: 2 }
  for (const [date, expected] of [['2026-03-07', ['05:06', '06:04']], ['2026-10-31', ['06:09', '05:10']]]) {
    const [a, b] = calculatePrayerDays({ ...ny, date }, 2)
    assert.deepEqual([a.timings.fajr.time, b.timings.fajr.time], expected)
    assert.equal(a.nextFajr.timestamp, b.timings.fajr.timestamp)
    assert.equal(buildPrayerWindows(a, new Date(a.timings.isha.timestamp)).at(-1).end.toISOString(), b.timings.fajr.timestamp)
    assert.deepEqual(getNextPrayer([a, b], new Date(a.timings.isha.timestamp)), b.timings.fajr)
    assert.equal(getNextPrayer([a], new Date(a.timings.isha.timestamp)), null)
  }
  const island = calculatePrayerDay({ ...input, latitude: -13.83, longitude: -171.75, timezone: 'Pacific/Apia' })
  assert.equal(zonedDateKey(new Date(island.timings.dhuhr.timestamp), island.timezone), input.date)
  assert.equal(shiftDateKey('2024-02-29', 1), '2024-03-01')
  assert.ok(Number.isNaN(+buildPrayerDate('02:30', new Date('2026-03-08T12:00:00Z'), ny.timezone)))
})

test('fallback city, unset zone, invalid method/date/coordinates and polar day never borrow old times', () => {
  const manual = { ...input, source: 'manual' }
  const schedule = (loc, method = 5, date = input.date) => prayerScheduleFor(loc, method, 'shafi', date)
  assert.equal(usePrefsStore.getInitialState().autoDetectLocation, false)
  assert.ok(schedule(manual).data)
  assert.ok(schedule({ ...manual, latitude: 0, longitude: 0, timezone: 'UTC' }).data)
  for (const invalid of [{ source: 'fallback' }, { source: undefined }, { timezone: undefined }, { timezone: 'Not/A_Zone' }, { latitude: NaN }, { longitude: 181 }, { latitude: 91 }]) {
    const result = schedule({ ...manual, ...invalid })
    assert.deepEqual(result.days, [])
    assert.equal(result.data, null)
    assert.ok(result.error)
  }
  assert.ok(schedule(manual, 99).error)
  assert.ok(schedule(manual, 5, '2025-02-29').error)
  assert.ok(schedule({ ...manual, latitude: 89, longitude: 20, timezone: 'Europe/Oslo' }, 5, '2026-06-21').error)
})

test('dashboard keeps the current window and next prayer separate across saved-zone midnight', () => {
  const zone = 'America/New_York'
  const location = { ...input, latitude: 40.71, longitude: -74, timezone: zone, source: 'manual' }
  const now = new Date('2026-12-04T05:10:00Z')
  const { days } = prayerScheduleFor(location, 2, 'shafi', '2026-12-04')
  const frame = prayerOverview(days, zone, now)
  assert.equal(frame.current.prayer, 'isha')
  assert.equal(zonedDateKey(frame.current.start, zone), '2026-12-03')
  assert.equal(frame.next.name, 'fajr')
  assert.equal(zonedDateKey(new Date(frame.next.timestamp), zone), '2026-12-04')
  assert.deepEqual(prayerOverview(days, 'Asia/Dhaka', now), { current: null, next: null })
  assert.deepEqual(prayerOverview(days, 'Invalid/Zone', now), { current: null, next: null })
})

test('the next Azan follows the times the user set, so Asr is never skipped for Maghrib', () => {
  const zone = 'Asia/Dhaka'
  const location = { latitude: 23.8103, longitude: 90.4125, timezone: zone, source: 'manual' }
  const { days, data } = prayerScheduleFor(location, 5, 'shafi', '2026-12-31')
  const prefs = structuredClone(DEFAULT_PRAYER_TIME_PREFERENCES)
  const next = at => prayerOverview(days, zone, new Date(at), prefs)
  const asr = epoch(data.timings.asr.timestamp)
  assert.equal(next(epoch(data.timings.dhuhr.timestamp)).next.name, 'asr', 'Right after the Dhuhr Azan')
  assert.equal(next(asr).next.name, 'maghrib', 'The default Asr Azan is at the start of its window')

  prefs.asr = { ...prefs.asr, azanOffsetMinutes: 45 }
  const waiting = next(asr + 10 * minute)
  assert.equal(waiting.current.prayer, 'asr')
  assert.equal(waiting.next.name, 'asr', 'The window is open but the Azan is still to come')
  assert.equal(epoch(waiting.next.timestamp), asr + 45 * minute)
  assert.notEqual(waiting.next.time, data.timings.asr.time)
  assert.equal(next(asr + 45 * minute).next.name, 'maghrib')

  prefs.asr = { ...prefs.asr, azanMode: 'fixed', azanFixedTime: '01:00' }
  assert.deepEqual(next(asr - minute).next, data.timings.asr, 'An unusable Azan time falls back to the prayer start')
  const last = next(epoch(data.timings.isha.timestamp))
  assert.equal(last.next.name, 'fajr')
  assert.equal(zonedDateKey(new Date(last.next.timestamp), zone), '2027-01-01')
})

test('Home and Namaz count live marks under the unchanged prayer log key', () => {
  const store = useLogsStore.getState(), date = '2026-12-31'
  const legacy = localStorage.getItem('selfsync-namaz')
  for (const [name, status] of [['Fajr', 'onTime'], ['dhuhr', 'late'], ['Asr', 'jamaat'], ['isha', 'missed']]) store.updatePrayer(date, name, status)
  assert.equal(NAMAZ_STORAGE_KEYS.prayerLogs, 'namaz-prayer-logs')
  const persisted = JSON.parse(localStorage.getItem('namaz-prayer-logs')).state.logs[date]
  assert.equal(getCompletedPrayerCount(persisted), 3)
  assert.equal(getPrayerStatusFromLog(persisted, 'Dhuhr'), 'late')
  assert.equal(store.getCompletionPercentage(date), 60)
  assert.equal(localStorage.getItem('selfsync-namaz'), legacy)
})

test('prayer month browsing handles month ends and rejects unreal or future log dates', () => {
  const now = new Date('2026-03-01T02:40:00Z')
  const prayerToday = zonedDateKey(now, 'Asia/Dhaka')
  assert.equal(zonedDateKey(now, 'America/Los_Angeles'), '2026-02-28')
  assert.equal(prayerToday, '2026-03-01')
  assert.equal(shiftPrayerMonth('2026-01-31', 1), '2026-02-01')
  assert.equal(formatPrayerDay('2026-02-01', 'en'), 'Sunday, February 1, 2026')
  assert.equal(prayerMonthWeeks('2028-02-29').flat().filter(Boolean).length, 29)
  assert.equal(isLoggableDay('2026-02-29', prayerToday), false)
  assert.equal(isLoggableDay('2026-03-02', prayerToday), false)
  assert.equal(isLoggableDay('2026-03-01', prayerToday), true)
})

test('prayer insights count a missed-only day and resolve conflicting log aliases by timestamp', () => {
  const logs = {
    '2026-01-31': { Fajr: { status: 'onTime', markedAt: 50 } },
    '2026-02-01': { Fajr: { status: 'onTime', markedAt: 100 }, fajr: { status: 'missed', markedAt: 200 } },
    '2026-02-02': { Dhuhr: { status: 'pending', markedAt: 300 } },
    '2026-02-03': { Fajr: { status: 'onTime', markedAt: 400 } },
  }
  const report = buildPrayerInsights(logs, '2026-02', '2026-02-02')
  assert.equal(report.recordedDays, 1)
  assert.equal(report.completed, 0)
  assert.equal(report.completionRate, 0)
  assert.equal(report.days[0].result.missed, 1)
  assert.equal(report.days[1].result.marked, 0)
  assert.equal(report.days[2].result, null)
})

test('pausing pending Quran playback prevents a late play promise from publishing playing', async () => {
  const surah = SURAHS[0]
  const pending = delayed()
  const ayahs = [{ number: 1, numberInSurah: 1, arabic: 'Verified fixture text', bangla: 'Fixture translation' }]
  const audio = { play: () => pending.promise, pause() {}, removeAttribute() {}, load() {} }
  const reader = new QuranReader(async () => ayahs, () => audio)
  await reader.select(surah)
  const play = reader.play(1)
  assert.equal(reader.snapshot().audioPending, true)
  reader.pause()
  pending.resolve()
  await play
  assert.equal(reader.snapshot().audioPending, false)
  assert.equal(reader.snapshot().playing, false)
  reader.close()
})

test('auto-location off never requests GPS and ignores a pending fix after manual opt-out', async () => {
  let calls = 0
  const fix = delayed(), manual = { ...input, source: 'manual' }, active = () => true
  const get = () => { calls++; return fix.promise }
  usePrefsStore.setState({ location: manual, autoDetectLocation: false })
  assert.equal(await refreshPrayerLocation(active, get), false)
  assert.equal(calls, 0)
  usePrefsStore.getState().setAutoDetectLocation(true)
  const pending = refreshPrayerLocation(active, get)
  usePrefsStore.getState().setAutoDetectLocation(false)
  fix.resolve({ latitude: 1, longitude: 2, source: 'device' })
  assert.equal(await pending, false)
  assert.equal(calls, 1)
  assert.equal(usePrefsStore.getState().location, manual)
})

test('device address keeps available building and street details without inventing them for coarse GPS', () => {
  const parts = { building: ' Sample House ', feature: '27', houseNumber: '27', road: 'Road 12', neighborhood: 'Test Sector',
    city: 'Dhaka', district: ' dhaka ', country: 'Bangladesh', formatted: '27 Road 12, Test Sector, Dhaka' }
  assert.deepEqual(formatDevicePrayerAddress(parts, 8), { label: 'Sample House, 27 Road 12, Test Sector, Dhaka, Bangladesh', precision: 'address' })
  assert.deepEqual(formatDevicePrayerAddress(parts, 380), { label: 'Test Sector, Dhaka, Bangladesh', precision: 'area' })
  assert.equal(formatDevicePrayerAddress({ formatted: '27 Road 12' }), null)
  assert.deepEqual(formatDevicePrayerAddress({ road: 'Road 12', formatted: '27 Road 12, Test Sector' }, 8),
    { label: '27 Road 12, Test Sector', precision: 'nearby' })
  assert.deepEqual(formatDevicePrayerAddress({ feature: 'Sample Public Park', publicPlace: true, country: 'Bangladesh' }, 160),
    { label: 'Sample Public Park, Bangladesh', precision: 'nearby' })
  assert.deepEqual(formatDevicePrayerAddress({ building: 'Sample House', road: 'Road 12', houseNumber: '27' }, 160),
    { label: 'Road 12', precision: 'nearby' })
  assert.equal(formatDevicePrayerAddress({}, 8), null)
})

test('geocoder prefers a nearby complete address and downgrades distant houses to known places', () => {
  const fix = { latitude: 23.81234, longitude: 90.41234, source: 'device', accuracy: 8 }
  const closest = { houseNumber: '27/A', road: 'Example Road', city: 'Sample City', postalCode: '1207',
    latitude: 23.81239, longitude: 90.41234 }
  const far = { ...closest, houseNumber: '99', latitude: 23.81834 }
  assert.deepEqual(selectPrayerAddress([{ city: 'Sample City' }, far, closest], fix),
    { label: '27/A Example Road, Sample City 1207', precision: 'address' })
  assert.deepEqual(selectPrayerAddress([far], fix), { label: 'Example Road, Sample City', precision: 'nearby' })
  assert.deepEqual(selectPrayerAddress([closest], { ...fix, accuracy: 160 }), { label: 'Example Road, Sample City', precision: 'nearby' })
  assert.deepEqual(selectPrayerAddress([far], { ...fix, accuracy: 160 }), { label: 'Sample City', precision: 'area' })
  assert.deepEqual(selectPrayerAddress([{ ...closest, latitude: undefined }], fix, true),
    { label: 'Sample City', precision: 'area' })
})

test('prayer clocks roll from noon into the afternoon and preserve the AM/PM period with Bengali digits', () => {
  assert.equal(formatPrayerTime12h('00:00'), '12:00 AM')
  assert.equal(formatPrayerTime12h('12:00'), '12:00 PM')
  assert.equal(formatPrayerTime12h('13:00'), '1:00 PM')
  assert.equal(formatPrayerTime12h('14:51'), '2:51 PM')
  assert.equal(formatPrayerTime12h('14:51', { banglaDigits: true }), '২:৫১ PM')
})

test('prayer location saves only the accepted GPS fix and does not overwrite a replacement', async () => {
  const original = usePrefsStore.getState()
  usePrefsStore.setState({ autoDetectLocation: true })
  try {
    const fix = { latitude: 23.81234, longitude: 90.41234, accuracy: 8, updatedAt: 100, houseNumber: '27', displayName: 'Sample House' }
    const saved = await refreshPrayerLocation(() => true, async () => fix)
    assert.equal(saved, usePrefsStore.getState().location)
    assert.equal(saved.accuracy, 8)
    assert.equal(saved.source, 'device')
    assert.equal(Object.hasOwn(saved, 'houseNumber'), false)
    assert.equal(Object.hasOwn(saved, 'displayName'), false)
    const pending = delayed()
    const lookup = refreshPrayerLocation(() => true, () => pending.promise)
    const replacement = { ...saved, latitude: 23.9 }
    usePrefsStore.getState().setLocation(replacement)
    pending.resolve(fix)
    assert.equal(await lookup, false)
    assert.equal(usePrefsStore.getState().location, replacement)
  } finally {
    usePrefsStore.setState({ autoDetectLocation: original.autoDetectLocation, location: original.location })
  }
})

test('civil midnight does not cancel a future Isha belonging to the previous solar date', () => {
  const loc = { latitude: 60.17, longitude: 24.94, timezone: 'Europe/Helsinki', source: 'manual' }
  const schedule = prayerScheduleFor(loc, 4, 'shafi', '2026-06-13')
  const now = epoch('2026-06-12T21:01:00Z') // 00:01 in Helsinki.
  assert.equal(schedule.data.date, '2026-06-13')
  assert.equal(getNextPrayer(schedule.days, new Date(now)).name, 'isha')
  const events = buildPrayerAlerts(schedule.days, options, now)
  const isha = events.find(a => a.id === 'prayer:2026-06-12:isha:azan')
  assert.ok(isha.time > now)
  assert.equal(zonedDateKey(new Date(isha.time), loc.timezone), schedule.date)
  assert.equal(events.filter(a => a.id === isha.id).length, 1)
})

test('dated Android plan queues tomorrow\'s actual Fajr once per kind over seven dates, never yesterday or past alarms', () => {
  const days = calculatePrayerDays({ ...input, date: '2026-03-15' }, 8)
  const now = epoch(days[0].timings.isha.timestamp)
  const plan = buildPrayerAlerts(days.slice(0, 7), options, now)
  assert.equal(plan.length, 60)
  assert.equal(new Set(plan.map(a => a.id)).size, plan.length)
  assert.ok(plan.every(a => a.time > now))
  assert.deepEqual(plan.slice(0, 2).map(a => [a.id, a.time]), [
    ['prayer:2026-03-16:fajr:reminder', epoch(days[1].timings.fajr.timestamp) - 10 * minute],
    ['prayer:2026-03-16:fajr:azan', epoch(days[1].timings.fajr.timestamp)],
  ])
  assert.notEqual(days[0].timings.fajr.time, days[1].timings.fajr.time)
  assert.match(plan.at(-1).id, /2026-03-21:isha:azan$/)
  const oneAtStart = buildPrayerAlerts([days[1]], { ...options, reminderMinutesBefore: 0 }, now)
  assert.equal(oneAtStart.length, 5)
  assert.ok(oneAtStart.every(a => a.kind === 'azan'))
})

test('global, per-prayer, quiet hours, invalid fixed Azan, changed offsets and past times are respected', () => {
  const [day] = calculatePrayerDays(input, 2)
  const now = epoch(day.timings.fajr.timestamp) - minute
  const make = patch => buildPrayerAlerts([day], { ...options, ...patch }, now)
  assert.deepEqual(make({ enabled: false }), [])
  assert.deepEqual(make({ azanEnabled: false, remindersEnabled: false }), [])
  assert.deepEqual(make({ quietHoursEnabled: true, quietHoursStart: '00:00', quietHoursEnd: '00:00' }), [])
  for (const [at, quiet] of [[22, true], [1, true], [7, false], [12, false]]) assert.equal(isWithinQuietHours(new Date(2026, 1, 1, at), '22:00', '07:00'), quiet)
  assert.equal(isWithinQuietHours(new Date(), '25:00', '07:00'), true)
  const preferences = structuredClone(options.preferences)
  preferences.fajr.alertsEnabled = false
  preferences.dhuhr = { ...preferences.dhuhr, azanMode: 'fixed', azanFixedTime: '01:00' }
  preferences.asr.azanOffsetMinutes = 15
  const changed = make({ preferences })
  assert.ok(!changed.some(a => a.id.includes(':fajr:') || a.id.endsWith(':dhuhr:azan')))
  assert.ok(changed.some(a => a.id.endsWith(':dhuhr:reminder')))
  assert.equal(changed.find(a => a.id.endsWith(':asr:azan')).time, epoch(day.timings.asr.timestamp) + 15 * minute)
  const asrAzan = changed.find(a => a.id.endsWith(':asr:azan'))
  assert.equal(asrAzan.timeString, computePrayerTimeConfig(day, 'asr', preferences.asr).azanTime, 'The widget shows when the Azan sounds')
  assert.equal(changed.find(a => a.id.endsWith(':asr:reminder')).timeString, day.timings.asr.time)
  assert.equal(computePrayerTimeConfig(day, 'dhuhr', preferences.dhuhr).azanTime, '--:--')
  assert.deepEqual(buildPrayerAlerts([], options, now), [])
})

test('retiring old and new prayer notifications keeps task/bill IDs and unknown owners', () => {
  const pending = [
    'task-prayer-12', 'loan-fajr', 'unowned', 'fajr:1771300500000', '2026-02-17:fajr:05:11', '2026-02-17:not-a-prayer:05:11',
    'prayer:2026-02-17:asr:reminder', 'task-x',
  ].map((tag, id) => ({ id, extra: { tag } }))
  pending.push({ id: 8, extra: { tag: 'other', category: 'prayer' } }, { id: 9 }, { id: 10, extra: { tag: 'prayer:custom', category: 'money' } })
  assert.deepEqual(ownedNotificationIds(pending, 'prayer').map(i => i.id), [3, 4, 6, 8])
  assert.deepEqual(ownedNotificationIds(pending, 'tasks').map(i => i.id), [0, 7])
})

test('native reconciliation reports permission results, never re-arms a superseded plan, and clears on cleanup failure', async () => {
  const calls = [], cleanup = delayed(), firstCleanup = delayed()
  let status = 'exact', block = true, fail = false
  const replace = async items => { calls.push(items.map(a => a.id)); return { status, count: status === 'ready' ? items.length : 0 } }
  const sync = createPrayerAlarmReconciler(replace, async () => {
    if (fail) throw Error('unconfirmed cleanup')
    if (block) { block = false; firstCleanup.resolve(); await cleanup.promise }
  })
  const old = sync([{ id: 'old' }]); await firstCleanup.promise
  const off = sync([]); cleanup.resolve()
  assert.equal(await old, null); await off
  assert.deepEqual(calls, [[]])
  assert.equal((await sync([{ id: 'future' }])).status, 'exact')
  status = 'permission'; assert.equal((await sync([{ id: 'future' }])).status, 'permission')
  status = 'ready'; assert.deepEqual(await sync([{ id: 'future' }]), { status: 'ready', count: 1 })
  fail = true; await assert.rejects(sync([{ id: 'obsolete' }]), /unconfirmed cleanup/)
  assert.deepEqual(calls.at(-1), [])
})

function edition(surah, id) {
  const first = 1 + SURAHS.slice(0, surah.number - 1).reduce((n, s) => n + s.verses, 0)
  return { number: surah.number, edition: { identifier: id }, ayahs: Array.from({ length: surah.verses }, (_, i) => ({ numberInSurah: i + 1, number: first + i, text: `${id} ${i + 1}` })) }
}

test('Quran text is joined by verified surah, edition and verse identity; a valid cache works offline', async t => {
  const savedWindow = global.window
  global.window = { localStorage }
  t.after(() => { if (savedWindow === undefined) delete global.window; else global.window = savedWindow; localStorage.removeItem(NAMAZ_STORAGE_KEYS.quranCache) })
  const [a, b] = [SURAHS[0], SURAHS[111]]
  const ar = edition(a, 'quran-uthmani'), bn = edition(a, 'bn.bengali')
  bn.ayahs.reverse()
  let payload = [bn, ar]
  const network = t.mock.method(global, 'fetch', async () => ({ ok: true, json: async () => ({ code: 200, data: payload }) }))
  const verified = await fetchSurahAyahs(a.number)
  assert.equal(verified[0].bangla, 'bn.bengali 1')
  assert.deepEqual(await fetchSurahAyahs(a.number), verified)
  assert.equal(network.mock.callCount(), 1)
  await assert.rejects(fetchSurahAyahs(b.number), /mismatched surah/)
  payload = [edition(b, 'quran-uthmani'), edition(b, 'bn.bengali')]
  payload[1].ayahs[0].number++
  await assert.rejects(fetchSurahAyahs(b.number), /do not match/)
  assert.equal(JSON.parse(localStorage.getItem(NAMAZ_STORAGE_KEYS.quranCache))[b.number], undefined)
})

test('one recitation keeps one player across ayahs and into the next surah', async () => {
  const tracks = [], jobs = []
  const settle = () => new Promise(resolve => setImmediate(resolve))
  const text = n => Array.from({ length: SURAHS[n - 1].verses }, (_, i) => ({ number: i + 1, numberInSurah: i + 1, arabic: 'a', bangla: 'b' }))
  const reader = new QuranReader(n => { const job = delayed(); jobs.push({ ...job, n }); return job.promise },
    url => { const audio = { src: url, async play() {}, pause() {}, removeAttribute() {}, load() {} }; tracks.push(audio); return audio })
  const open = reader.select(SURAHS[0], 6, true); jobs[0].resolve(text(1)); await open
  const id = reader.snapshot().playbackId
  const seen = []
  const unsubscribe = reader.subscribe(() => seen.push(reader.snapshot()))
  tracks[0].ended = tracks[0].paused = true
  tracks[0].onpause(); tracks[0].onended(); await settle()
  assert.equal(reader.snapshot().audioAyah, 7)
  assert.match(tracks[0].src, /001007\.mp3$/)
  tracks[0].onended()
  assert.equal(reader.snapshot().surah.number, 2, 'The next surah follows the last ayah')
  jobs[1].resolve(text(2)); await settle()
  assert.match(tracks[0].src, /002001\.mp3$/)
  assert.ok(seen.every(s => s.playbackId === id && s.playing && s.audioAyah), 'The player never closes or blinks in between')
  assert.equal(tracks.length, 1, 'One audio element')

  reader.mediaAction({ action: 'next', playbackId: id }); await settle()
  assert.equal(reader.snapshot().audioAyah, 2)
  reader.mediaAction({ action: 'nextSurah', playbackId: id })
  assert.equal(reader.snapshot().surah.number, 3)
  reader.mediaAction({ action: 'playPause', playing: false, playbackId: id })
  jobs[2].resolve(text(3)); await settle()
  assert.equal(reader.snapshot().playing, false, 'Pausing while a surah loads keeps it paused')
  assert.equal(reader.snapshot().playbackId, id)
  reader.mediaAction({ action: 'playPause', playing: true, playbackId: id }); await settle()
  assert.match(tracks[0].src, /003001\.mp3$/); assert.equal(reader.snapshot().playing, true)
  tracks[0].onerror()
  assert.equal(reader.snapshot().playbackId, id, 'After a lost connection Play in the notification can retry')
  await reader.resume(); assert.equal(reader.snapshot().playing, true)
  unsubscribe(); reader.stop(); assert.equal(reader.snapshot().playbackId, null)

  const last = reader.select(SURAHS[113], 6, true); jobs[3].resolve(text(114)); await last
  tracks.at(-1).onended(); await settle()
  assert.equal(reader.snapshot().playbackId, null, 'The recitation ends after An-Nas')
  reader.close()
})

test('rapid Quran A -> B offline -> C cannot attach A text, audio, ended handlers or a bookmark position to another header', async () => {
  const [a, b, c] = SURAHS
  const jobs = [], tracks = []
  const reader = new QuranReader((number, signal) => { const job = delayed(); jobs.push({ ...job, number, signal }); return job.promise }, url => {
    const promise = delayed()
    const audio = { url, pending: promise, play: () => promise.promise, pause() { this.paused = true }, removeAttribute() { this.url = '' }, load() {} }
    tracks.push(audio); return audio
  })
  const text = n => [{ number: n, numberInSurah: 1, arabic: `text ${n}`, bangla: `translation ${n}`, pronunciation: '' }]
  const staleText = reader.select(c)
  const open = reader.select(a); jobs[1].resolve(text(a.number)); await open
  const playing = reader.play(1), oldEnded = tracks[0].onended, staleId = reader.snapshot().playbackId
  assert.match(tracks[0].url, /001001\.mp3$/)
  const unavailable = reader.select(b); assert.equal(reader.snapshot().surah.number, b.number)
  assert.deepEqual(reader.snapshot().ayahs, []); assert.equal(tracks[0].paused, true); assert.equal(tracks[0].url, '')
  jobs[2].reject(Error('offline')); await unavailable
  tracks[0].pending.resolve(); await playing; oldEnded()
  jobs[0].resolve(text(c.number)); await staleText
  assert.equal(reader.snapshot().surah.number, b.number); assert.ok(reader.snapshot().error)
  assert.deepEqual(reader.snapshot().ayahs, []); assert.equal(reader.snapshot().playbackId, null); assert.equal(reader.snapshot().playing, false)
  await reader.play(1); assert.equal(tracks.length, 1)
  const retry = reader.select(c, 1, true); jobs[3].resolve(text(c.number)); await Promise.resolve()
  tracks[1].pending.resolve(); await retry
  assert.match(tracks[1].url, /003001\.mp3$/); assert.equal(reader.snapshot().playing, true)
  const liveId = reader.snapshot().playbackId
  assert.ok(liveId); assert.notEqual(staleId, liveId)
  for (const action of ['playPause', 'next', 'previous', 'stop']) reader.mediaAction({ action, playing: false, playbackId: staleId })
  assert.equal(reader.snapshot().playbackId, liveId); assert.equal(reader.snapshot().playing, true)
  reader.mediaAction({ action: 'playPause', playing: false, playbackId: liveId }); assert.equal(reader.snapshot().playing, false)
  reader.close(); assert.equal(tracks[1].paused, true); assert.deepEqual(reader.snapshot().ayahs, []); assert.equal(reader.snapshot().surah, null)
  reader.mediaAction({ action: 'playPause', playing: true, playbackId: liveId }); assert.equal(reader.snapshot().playing, false)
})
