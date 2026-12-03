const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createElement } = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const { NAMAZ_STORAGE_KEYS } = require('@/features/namaz/constants/storageKeys')
const { useLogsStore } = require('@/features/namaz/store/logsStore')
const { bindPrayerLogSelection, getDashboardWeek } = require('@/features/namaz/utils/dashboardPrayerLog')
const { zonedDateKey } = require('@/features/namaz/utils/dateHelpers')
const PrayerTimeCard = require('@/features/namaz/components/DashboardView/PrayerTimeCardList').default
const StreakWidget = require('@/features/namaz/components/DashboardView/StreakWidget').default

const markPrayer = (prayer, status, intendedDate) => useLogsStore.getState().updatePrayer(intendedDate, prayer, status)
const storedLogs = () => JSON.parse(localStorage.getItem(NAMAZ_STORAGE_KEYS.prayerLogs)).state.logs

test('logging across midnight after both DST changes only updates the date the sheet showed', () => {
  useLogsStore.setState({ logs: {} })
  const zone = 'America/New_York'
  for (const [midnight, openedDate, nextDate] of [
    ['2026-03-09T04:00:00Z', '2026-03-08', '2026-03-09'],
    ['2026-11-02T05:00:00Z', '2026-11-01', '2026-11-02'],
  ]) {
    const at = Date.parse(midnight)
    const selection = bindPrayerLogSelection(zonedDateKey(new Date(at - 1), zone), 'Isha', markPrayer)
    const displayedNow = zonedDateKey(new Date(at), zone)
    assert.equal(displayedNow, nextDate)
    assert.equal(selection.date, openedDate)
    markPrayer('Isha', 'missed', displayedNow)

    selection.mark('jamaat')

    assert.equal(storedLogs()[openedDate].Isha.status, 'jamaat')
    assert.equal(storedLogs()[displayedNow].Isha.status, 'missed')
  }
})

test('a zone change at the same instant cannot move the selected log to another date', () => {
  useLogsStore.setState({ logs: {} })
  const instant = new Date('2026-03-08T04:30:00Z')
  const originalDate = zonedDateKey(instant, 'America/New_York')
  const changedDate = zonedDateKey(instant, 'Asia/Dhaka')
  const selection = bindPrayerLogSelection(originalDate, 'Maghrib', markPrayer)
  assert.deepEqual(storedLogs(), {}) // Opening or dismissing does not itself write a log.
  assert.equal(selection.date, '2026-03-07')
  assert.equal(changedDate, '2026-03-08')

  selection.mark('onTime')

  assert.deepEqual(Object.keys(storedLogs()), [originalDate])
  assert.equal(storedLogs()[originalDate].Maghrib.status, 'onTime')
})

test('the dated prayer list exposes five named dialog triggers with their current statuses', () => {
  const entry = { prayerStart: '05:00', adhan: '05:00', jamaat: '05:15', endTime: '06:20', status: 'pending' }
  const prayerTimes = { Fajr: entry, Dhuhr: entry, Asr: entry, Maghrib: entry, Isha: { ...entry, status: 'missed' } }
  const markup = renderToStaticMarkup(createElement(PrayerTimeCard, {
    date: '2026-03-08', language: 'en', prayerTimes, onMarkPrayer: markPrayer,
  }))
  assert.match(markup, /<time datetime="2026-03-08">March 8, 2026<\/time>/i)
  assert.equal([...markup.matchAll(/<button[^>]*aria-haspopup="dialog"/g)].length, 5)
  assert.match(markup, /<button[^>]*aria-label="Log Fajr: Pending"/)
  assert.match(markup, /<button[^>]*aria-label="Log Isha: Missed"/)
})

test('weekly completions use seven consecutive date keys and resolve duplicate prayer names', () => {
  const today = zonedDateKey(new Date('2026-03-09T04:15:00Z'), 'America/New_York')
  const logs = {
    '2026-03-02': { Fajr: { status: 'onTime' } },
    '2026-03-03': { Fajr: { status: 'onTime' } },
    '2026-03-05': { isha: { status: 'missed' } },
    '2026-03-07': { Fajr: { status: 'onTime', markedAt: 1 }, fajr: { status: 'missed', markedAt: 2 }, Dhuhr: { status: 'pending' } },
    '2026-03-08': { Fajr: { status: 'onTime' }, fajr: { status: 'late', markedAt: 2 }, dhuhr: { status: 'jamaat' }, asr: { status: 'late' } },
    '2026-03-09': { Isha: { status: 'onTime' } },
    '2026-03-10': { Isha: { status: 'onTime' } },
  }
  assert.deepEqual(getDashboardWeek(logs, today), [
    { date: '2026-03-03', completed: 1 },
    { date: '2026-03-04', completed: 0 },
    { date: '2026-03-05', completed: 0 },
    { date: '2026-03-06', completed: 0 },
    { date: '2026-03-07', completed: 0 },
    { date: '2026-03-08', completed: 3 },
    { date: '2026-03-09', completed: 1 },
  ])
})

test('empty weekly history displays seven explicitly dated zero counts across a year boundary', () => {
  useLogsStore.setState({ logs: {} })
  const markup = renderToStaticMarkup(createElement(StreakWidget, {
    date: '2027-01-02', language: 'en', currentStreak: 0, bestStreak: 0, todayProgress: 0, totalPrayers: 5,
  }))
  const history = markup.match(/<ol\b[^>]*>.*?<\/ol>/)[0]
  const dates = [...history.matchAll(/<time[^>]*datetime="([^"]+)"/gi)].map(match => match[1])
  assert.deepEqual(dates, ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'])
  assert.equal([...history.matchAll(/<li[^>]*>.*?0\/5<span class="sr-only"> completed<\/span><\/span><\/li>/g)].length, 7)
  assert.doesNotMatch(history, /style="height:/)
  assert.match(history, /datetime="2027-01-02" aria-current="date"/i)
})
