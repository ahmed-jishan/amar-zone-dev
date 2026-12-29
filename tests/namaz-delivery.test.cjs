const { test } = require('node:test')
const assert = require('node:assert/strict')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const azan = require('@/lib/native/azan')
const notifications = require('@/lib/native/notifications')
const scheduler = require('@/features/namaz/hooks/useAzanScheduler')
const clock = require('@/features/namaz/hooks/usePrayerTimes')
const PrayerReminderStatus = require('@/features/namaz/components/PrayerReminderStatus').default
const { formatPrayerAlertTime, readNativePrayerDelivery } = require('@/features/namaz/utils/prayerDelivery')

const timezone = 'Asia/Dhaka'
const date = '2026-12-03'
const now = Date.parse('2026-12-02T23:30:00Z')
const offsetAzan = { id: `prayer:${date}:fajr:azan`, kind: 'azan', label: 'Fajr', time: Date.parse('2026-12-02T23:54:00Z'), timeString: '06:02' }
const reminder = { ...offsetAzan, id: `prayer:${date}:fajr:reminder`, kind: 'reminder', time: Date.parse('2026-12-02T23:52:00Z') }
const request = [reminder, offsetAzan]
const receipt = ({ id, time }) => ({ id, time })

test('legacy counts and a wrong API readiness signal never identify an armed alarm', () => {
  for (const result of [null, {}, { status: 'ready', count: request.length }, { status: 'ready', count: 1 },
    { display: 'granted' }, { exact_alarm: 'granted' }, { status: 'granted', count: 0 },
    { status: 'ready', count: 0, armed: [], blockedKinds: [] }]) {
    assert.deepEqual(readNativePrayerDelivery(request, result), { state: 'unconfirmed', alarms: [], blockedKinds: [] })
  }
  assert.deepEqual(readNativePrayerDelivery(request, { status: 'channel', count: 1 }), { state: 'unconfirmed', alarms: [], blockedKinds: 'unknown' })
  // Android reports 'empty' when, for example, quiet hours cover every requested alarm.
  for (const status of ['permission', 'exact', 'empty']) {
    assert.deepEqual(readNativePrayerDelivery(request, { status, count: 0 }), { state: status, alarms: [], blockedKinds: [] })
    assert.equal(readNativePrayerDelivery(request, { status, count: 1, armed: [receipt(reminder)], blockedKinds: [] }).state, 'unconfirmed')
  }
})

test('partial Android results keep confirmed instants and identify only the blocked kinds', () => {
  for (const [open, blocked] of [[offsetAzan, reminder], [reminder, offsetAzan]]) {
    assert.deepEqual(readNativePrayerDelivery(request, { status: 'channel', count: 1, armed: [receipt(open)], blockedKinds: [blocked.kind] }), {
      state: 'android', alarms: [open], blockedKinds: [blocked.kind],
    })
  }
  assert.deepEqual(readNativePrayerDelivery(request, { status: 'channel', count: 0, armed: [], blockedKinds: ['azan', 'reminder'] }), {
    state: 'unconfirmed', alarms: [], blockedKinds: ['azan', 'reminder'],
  })
  for (const invalid of [
    { armed: [{ ...receipt(offsetAzan), time: offsetAzan.time - 60_000 }] },
    { armed: [offsetAzan.id] },
    { armed: [{ ...receipt(offsetAzan), id: 'not-requested' }] },
    { count: 2 },
    { count: 2, armed: [receipt(offsetAzan), receipt(offsetAzan)] },
    { status: 'channel', blockedKinds: ['azan'] },
  ]) {
    const result = readNativePrayerDelivery(request, { status: 'ready', count: 1, armed: [receipt(offsetAzan)], blockedKinds: [], ...invalid })
    assert.equal(result.state, 'unconfirmed')
    assert.deepEqual(result.alarms, [])
  }
  // Native receipt order need not match the requested plan, which is sorted by instant.
  assert.deepEqual(readNativePrayerDelivery(request, { status: 'ready', count: 2, armed: [receipt(offsetAzan), receipt(reminder)], blockedKinds: [] }).alarms, request)
})

test('the card shows the acknowledged type and actual saved-zone date and clock, not onset', t => {
  let time = now
  let snapshot = readNativePrayerDelivery(request, { status: 'channel', count: 1, armed: [receipt(offsetAzan)], blockedKinds: ['reminder'] })
  t.mock.method(scheduler, 'usePrayerDelivery', () => ({ ...snapshot, timezone }))
  t.mock.method(clock, 'usePrayerClock', () => new Date(time))
  const days = [{ date, timezone, timings: { fajr: { name: 'fajr', time: '06:02', timestamp: '2026-12-03T00:02:00Z' } } }]
  const render = (language = 'en') => renderToStaticMarkup(React.createElement(PrayerReminderStatus, { language, days }))

  const english = render()
  assert.match(english, /Next alarm armed by Android.*Fajr · Azan.*<time[^>]*>3 Dec 2026, 5:54 AM<\/time> · Asia\/Dhaka/)
  assert.match(english, /2026-12-02T23:54:00\.000Z/)
  assert.match(english, /Blocked channels: Reminder/)
  assert.match(english, /even when the app is closed/)
  assert.match(english, /Force-stop.*muted channels and Do Not Disturb/)
  assert.doesNotMatch(english, /Next prayer|6:02 AM|5:52 AM/)
  assert.match(render('bn'), /৫:৫৪ AM.*Asia\/Dhaka/)
  assert.equal(formatPrayerAlertTime(offsetAzan.time, 'America/New_York', 'en'), '2 Dec 2026, 6:54 PM')
  assert.equal(formatPrayerAlertTime(offsetAzan.time, undefined, 'en'), null)
  assert.equal(formatPrayerAlertTime(offsetAzan.time, 'Not/A_Zone', 'en'), null)
  assert.equal(formatPrayerAlertTime(reminder.time, 'Asia/Dhaka', 'en'), '3 Dec 2026, 5:52 AM')

  time = offsetAzan.time
  assert.match(render(), /No upcoming Android alarm is confirmed/)
  assert.doesNotMatch(render(), /<time|Next alarm armed/)
  snapshot = readNativePrayerDelivery(request, { status: 'channel', count: 1 })
  assert.match(render(), /Android reports a blocked prayer notification channel.*No upcoming Android alarm is confirmed/)
  assert.doesNotMatch(render(), /<time|Next alarm armed/)

  snapshot = { state: 'browser', alarms: [reminder], blockedKinds: [] }
  time = now
  assert.match(render(), /Next foreground alert.*Fajr · Reminder.*Foreground only:.*No background alerts/)
  assert.doesNotMatch(render(), /armed|confirmed|06:02/)
})

test('a native acknowledgement in flight cannot confirm a replaced or cleared plan', async () => {
  let acknowledge, entered
  const first = new Promise(resolve => { acknowledge = resolve })
  const started = new Promise(resolve => { entered = resolve })
  const calls = []
  const reconcile = azan.createPrayerAlarmReconciler(async items => {
    calls.push(items)
    if (items.length) { entered(); return first }
    return { status: 'ready', count: 0, armed: [], blockedKinds: [] }
  }, async () => {})
  const old = reconcile(request)
  await started
  const cleared = reconcile([])
  acknowledge({ status: 'ready', count: 2, armed: request.map(receipt), blockedKinds: [] })
  assert.equal(await old, null)
  assert.deepEqual(await cleared, { status: 'ready', count: 0, armed: [], blockedKinds: [] })
  assert.deepEqual(calls, [request, []])
})

test('the scheduler never uses web readiness in a native shell and only delivers from a focused unlocked tab', async t => {
  const settingsStore = require('@/features/settings/store/settingsStore')
  const prefsStore = require('@/features/namaz/store/prefsStore')
  const settings = { notificationsEnabled: true, notificationCategories: { prayer: true }, language: 'en', quietHoursEnabled: false }
  const prefs = { azanEnabled: false, remindersEnabled: true, reminderMinutesBefore: 10, prayerTimePreferences: { fajr: { alertsEnabled: true } } }
  t.mock.method(settingsStore.useSettingsStore, 'getState', () => settings)
  t.mock.method(prefsStore.usePrefsStore, 'getState', () => prefs)
  t.mock.method(settingsStore, 'useSettingsStore', select => select(settings))
  t.mock.method(prefsStore, 'usePrefsStore', select => select(prefs))
  const day = { date, timezone, timings: { fajr: { timestamp: '2026-12-03T00:02:00Z', time: '06:02' } } }
  t.mock.method(clock, 'usePrayerTimes', () => ({ data: day, days: [day], date }))
  const effects = []
  t.mock.method(React, 'useEffect', effect => effects.push(effect))
  t.mock.method(React, 'useReducer', () => [0, () => {}])
  let platform = 'android', at = now, focused = false, permission = 'granted', permissionReads = 0, deliveryBlocked = false
  t.mock.method(Date, 'now', () => at)
  t.mock.method(azan, 'isNativeAzanSupported', () => platform === 'android')
  t.mock.method(notifications, 'isNativeNotificationPlatform', () => platform !== 'web')
  const replace = t.mock.method(azan, 'replaceNativePrayerAlarms', async items => ({ status: 'ready', count: items.length }))
  const timers = new Map(), delivered = []
  const document = { hidden: false, hasFocus: () => focused }
  const window = {
    setTimeout: callback => { const id = timers.size + 1; timers.set(id, callback); return id },
    clearTimeout: id => timers.delete(id),
  }
  const oldWindow = globalThis.window, oldDocument = globalThis.document
  Object.assign(globalThis, { window, document })
  t.after(() => { Object.assign(globalThis, { window: oldWindow, document: oldDocument }) })
  const runSchedule = async () => {
    effects.length = 0
    scheduler.useAzanScheduler()
    const cleanup = effects[1]()
    await Promise.resolve()
    return cleanup
  }
  function BrowserNotification(label) {
    if (deliveryBlocked) throw Error('Notification constructor blocked')
    delivered.push(label)
  }
  Object.defineProperty(BrowserNotification, 'permission', { get: () => { permissionReads++; return permission } })
  window.Notification = BrowserNotification

  let cleanup = await runSchedule()
  assert.equal(replace.mock.callCount(), 1)
  assert.equal(scheduler.usePrayerDelivery.getState().state, 'unconfirmed')
  cleanup()
  platform = 'ios'
  cleanup = await runSchedule()
  assert.equal(scheduler.usePrayerDelivery.getState().state, 'unsupported')
  cleanup()
  platform = 'web'
  delete window.Notification
  cleanup = await runSchedule()
  assert.equal(scheduler.usePrayerDelivery.getState().state, 'unsupported')
  assert.equal(timers.size, 0)
  assert.equal(permissionReads, 0)
  cleanup()

  window.Notification = BrowserNotification
  permission = 'denied'
  cleanup = await runSchedule()
  assert.equal(scheduler.usePrayerDelivery.getState().state, 'permission')
  assert.equal(timers.size, 0)
  cleanup()

  permission = 'granted'
  cleanup = await runSchedule()
  const { state, alarms, timezone: planTimezone } = scheduler.usePrayerDelivery.getState()
  assert.equal(state, 'browser')
  assert.deepEqual(alarms, [reminder])
  assert.equal(planTimezone, timezone)
  const fire = timers.values().next().value
  at = reminder.time
  fire()
  focused = true
  document.hidden = true
  fire()
  assert.deepEqual(delivered, [])
  document.hidden = false
  fire()
  assert.deepEqual(delivered, ['Fajr'])
  deliveryBlocked = true
  fire()
  assert.equal(scheduler.usePrayerDelivery.getState().state, 'browser')
  assert.equal(scheduler.usePrayerDelivery.getState().browserAlertFailed, true)
  cleanup()
  deliveryBlocked = false
  fire()
  assert.deepEqual(delivered, ['Fajr'])
  assert.equal(timers.size, 0)
  assert.equal(scheduler.usePrayerDelivery.getState().state, 'checking')
})
