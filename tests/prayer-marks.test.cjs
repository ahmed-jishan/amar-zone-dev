const { test } = require('node:test')
const assert = require('node:assert/strict')
const { collectPrayerMarks } = require('@/lib/native/azan')
const { savePrayerMarks } = require('@/features/namaz/utils/prayerMarks')
const { useLogsStore } = require('@/features/namaz/store/logsStore')

const day = '2026-12-30'
const bridge = ids => { const cleared = []; return { cleared, readMarks: async () => ({ ids }), clearMarks: async value => { cleared.push(value.ids) } } }

test('a notification answer is logged once and never replaces a status chosen in the app', async () => {
  useLogsStore.getState().updatePrayer(day, 'Dhuhr', 'jamaat')
  const native = bridge([`prayer:${day}:fajr:azan`, `prayer:${day}:dhuhr:azan`, `prayer:${day}:asr:reminder`, 'nonsense', 7])
  await collectPrayerMarks(savePrayerMarks, native)
  const status = prayer => useLogsStore.getState().getPrayerStatus(day, prayer)
  assert.deepEqual(['Fajr', 'Dhuhr', 'Asr'].map(status), ['onTime', 'jamaat', 'pending'])
  assert.equal(native.cleared.length, 1)
})

test('answers stay on the device when they could not be saved', async () => {
  const native = bridge([`prayer:${day}:isha:azan`])
  await assert.rejects(collectPrayerMarks(() => { throw new Error('storage full') }, native), /storage full/)
  assert.deepEqual(native.cleared, [])
  const none = bridge(undefined)
  await collectPrayerMarks(() => assert.fail('nothing to save'), none)
  assert.deepEqual(none.cleared, [])
})
