const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
require('./register.cjs')
const { createElement } = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
require('framer-motion') // Server renderer, not a mock browser animation loop.

global.window = Object.assign(new EventTarget(), { localStorage })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } })
const refresh = () => window.dispatchEvent(new Event('selfsync:data-refreshed'))
const put = (key, value) => localStorage.setItem(key, JSON.stringify(value))
const read = key => JSON.parse(localStorage.getItem(key))
const render = (component, props = {}) => renderToStaticMarkup(createElement(component, props))
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`)

const memo = { id: 'ordinary', type: 'text', title: 'Field notes', category: 'work', tags: ['visit'],
  pinned: false, createdAt: 1000, updatedAt: 1000, body: '# Visit\n**Sample** <b>literal</b>' }
const legacy = { ...memo, id: 'old-entry', title: 'Old login', type: 'password',
  username: 'fixture-account', password: 'fixture-secret', url: 'https://legacy.example', body: undefined }
const past = Date.now() - 86_400_000
put('az-notes', [memo, legacy])
put('az-zakat-prefs', { marketMode: 'live', manualGoldPrice: 1, manualSilverPrice: 2, goldWeight: 7.5, silverWeight: 52.5 })
put('az-zakat-market-cache', { goldPrice: 100, silverPrice: 10, timestamp: past })

const { useNotesStore: notes, selectVisibleNotes } = require('@/features/notes/store/notesStore')
const { noteWebUrl, isNoteImage } = require('@/features/notes/types')
const NoteBody = require('@/features/notes/components/NoteBody').default
const NoteReader = require('@/features/notes/components/NoteReaderModal').default
const NotesList = require('@/features/notes/components/NotesList').default
const { useHealthStore: health } = require('@/features/health/store/healthStore')
const { BMI_FIELDS, fromMetric, measurementText, metricMeasurement, assessBMI, bmiDisplayValue, rawBMI } = require('@/features/health/types')
const { useZakatStore: zakat } = require('@/features/zakat/store/zakatStore')
const { parseZakatNumber, computeZakat, DEFAULT_ZAKAT_INPUTS: blank, formatBDT, MARKET_FX_TTL_MS } = require('@/features/zakat/types')
const { fetchMarketPrices } = require('@/features/zakat/services/marketApi')
const Disclaimer = require('@/features/zakat/components/ui/DisclaimerCard').default
const GoldStep = require('@/features/zakat/components/steps/StepGold').default
const SilverStep = require('@/features/zakat/components/steps/StepSilver').default
const NisabStep = require('@/features/zakat/components/steps/StepNisabMethod').default

beforeEach(() => {
  localStorage.clear()
  navigator.onLine = true
  refresh()
  notes.setState({ searchQuery: '', categoryFilter: 'all', typeFilter: 'all', statusFilter: 'active', sortBy: 'pinned' })
})

test('Notes subscribers see create, query, edits and category changes on the same tick', t => {
  let titles = []
  t.after(notes.subscribe(s => { titles = selectVisibleNotes(s).map(n => n.title) }))
  const s = notes.getState()
  s.setStatusFilter('trashed')
  s.setSearchQuery('old filter')
  assert.equal(s.addNote('text', { title: ' Journal ', body: 'Morning walk', tags: ['park'], category: 'personal' }), true)
  assert.deepEqual(titles, ['Journal'])
  const id = notes.getState().notes[0].id
  s.setSearchQuery(' WALK ')
  assert.deepEqual(titles, ['Journal'])
  s.setSearchQuery('other')
  assert.deepEqual(titles, [])
  s.updateNote(id, { title: 'New title', body: 'Other plans', category: 'work', reminderAt: 5000 })
  assert.deepEqual(titles, ['New title'])
  s.setCategoryFilter('personal')
  assert.deepEqual(titles, [])
  assert.equal(read('az-notes')[0].reminderAt, 5000)
  assert.equal(s.addNote('text', { title: '  ', category: 'work' }), false)
})

test('Notes Trash survives reload and age; Undo and Restore retain contents and the original folder', () => {
  put('az-notes', [memo, { ...memo, id: 'old-trash', trashedAt: 0 }])
  refresh()
  const s = notes.getState()
  assert.equal(s.permanentDeleteNote(memo.id, true), false)
  assert.equal(s.deleteNote(memo.id), true)
  assert.equal(selectVisibleNotes(notes.getState()).length, 0)
  assert.equal(read('az-notes').length, 2)
  assert.equal(s.restoreNote(memo.id), true)
  assert.equal(selectVisibleNotes(notes.getState())[0].body, memo.body)
  s.archiveNote(memo.id)
  const archivedAt = notes.getState().notes[0].archivedAt
  s.softDeleteNote(memo.id)
  refresh()
  s.setStatusFilter('archived')
  assert.deepEqual(selectVisibleNotes(notes.getState()), [])
  assert.equal(s.permanentDeleteNote(memo.id, true), false)
  s.setStatusFilter('trashed')
  assert.equal(selectVisibleNotes(notes.getState()).length, 2)
  assert.equal(s.permanentDeleteNote(memo.id, false), false)
  assert.equal(s.permanentDeleteNote(memo.id), false)
  assert.equal(s.restoreNote(memo.id), true)
  assert.equal(s.permanentDeleteNote(memo.id, true), false)
  assert.equal(s.permanentDeleteNote('old-trash', true), true)
  assert.equal(s.permanentDeleteNote('old-trash', true), false)
  s.setStatusFilter('archived')
  assert.deepEqual(selectVisibleNotes(notes.getState()).map(n => [n.id, n.body, n.archivedAt]), [[memo.id, memo.body, archivedAt]])
  assert.deepEqual(read('az-notes').map(n => n.id), [memo.id])
})

test('Legacy credentials are preserved, hidden by default, excluded from content search and cannot be created or edited', () => {
  put('az-notes', [legacy, memo])
  refresh()
  const s = notes.getState()
  const bytes = localStorage.getItem('az-notes')
  assert.equal(s.addNote('password', legacy), false)
  assert.equal(s.addNote('password', { title: 'New credential', category: 'work' }), false)
  assert.equal(s.updateNote(legacy.id, { title: 'Changed', category: 'work' }), false)
  assert.equal(s.updateNote(memo.id, { ...memo, password: 'not allowed' }), false)
  assert.equal(s.addNote('link', { title: 'Login', category: 'work', url: 'https://user:password@example.org' }), false)
  s.setSearchQuery(legacy.username)
  assert.deepEqual(selectVisibleNotes(notes.getState()), [])
  assert.equal(localStorage.getItem('az-notes'), bytes)
  assert.equal(s.addNote('text', { title: 'Unrelated', category: 'other' }), true)
  assert.deepEqual(read('az-notes').find(n => n.id === legacy.id), JSON.parse(JSON.stringify(legacy)))

  const reader = render(NoteReader, { noteId: legacy.id, onClose() {}, onTrashed() {} })
  assert.match(reader, /stored unencrypted/)
  assert.match(reader, /Reveal legacy details/)
  assert.doesNotMatch(reader, /fixture-account|fixture-secret|legacy\.example|title="(?:Edit|Share)"|Delete permanently/)
  assert.doesNotMatch(render(NotesList), /fixture-account|fixture-secret|Create Password note/)
})

test('Note preview and reader render Markdown as elements but note HTML and unsupported links only as text', () => {
  const text = '## Heading\n**bold** *em* `code`\n<b>literal</b>\n[Web](https://example.org/path) [File](file:///sample)\n```\n<i>sample</i>\n```'
  const html = render(NoteBody, { text })
  assert.match(html, /<h2>Heading<\/h2>/)
  assert.match(html, /<strong>bold<\/strong>/)
  assert.match(html, /&lt;b&gt;literal&lt;\/b&gt;/)
  assert.match(html, /<pre><code>&lt;i&gt;sample&lt;\/i&gt;<\/code><\/pre>/)
  assert.match(html, /href="https:\/\/example.org\/path"/)
  assert.doesNotMatch(html, /<b>|href="file:/)
  assert.match(render(NoteReader, { noteId: memo.id, onClose() {}, onTrashed() {} }), /<strong>Sample<\/strong> &lt;b&gt;literal/)
  assert.equal(noteWebUrl('example.org/path', true), 'https://example.org/path')
  assert.equal(noteWebUrl('file:///sample', true), null)
  assert.equal(isNoteImage('data:image/png;base64,YQ=='), true)
  assert.equal(isNoteImage('https://example.org/picture'), false)
  assert.equal(isNoteImage('data:text/html;base64,YQ=='), false)
})

test('Reading a pre-tags password note does not rewrite its storage or lose its recovery fields', () => {
  const older = { ...legacy, tags: undefined, recoveryHint: 'fixture hint' }
  put('az-notes', [older]); const untouched = localStorage.getItem('az-notes'); refresh()
  assert.equal(localStorage.getItem('az-notes'), untouched)
  assert.equal(notes.getState().getFilteredNotes()[0].password, legacy.password)
  notes.getState().addNote('text', { title: 'New memo', category: 'other' })
  assert.deepEqual(read('az-notes')[1], { ...JSON.parse(JSON.stringify(older)), tags: [] })
})

test('An import event re-reads Notes and BMI before the next local edit; clear does not resurrect records', () => {
  notes.getState().addNote('text', { title: 'Old', category: 'work' })
  health.getState().calculateAndSave(65, 170)
  const imported = { id: 'imported-bmi', weightKg: 70, heightCm: 175, bmi: 22.9, category: 'normal', date: 1000 }
  put('az-notes', [memo]); put('az-health', [imported]); refresh()
  notes.getState().addNote('text', { title: 'After restore', category: 'work' })
  health.getState().calculateAndSave(82, 180)
  assert.deepEqual(read('az-notes').map(n => n.title), ['After restore', memo.title])
  assert.deepEqual(read('az-health').slice(1), [imported])
  localStorage.clear(); refresh()
  assert.deepEqual(notes.getState().notes, [])
  assert.equal(notes.getState().analytics.totalNotes, 0)
  assert.deepEqual(health.getState().history, [])
})

test('Unreadable imports and duplicate note IDs cannot be overwritten or purged on the next action', () => {
  put('az-notes', [memo, { ...memo, trashedAt: past }]); localStorage.setItem('az-health', '{'); localStorage.setItem('az-zakat-prefs', 'null'); refresh()
  const bytes = localStorage.getItem('az-notes')
  assert.equal(notes.getState().addNote('text', { title: 'No overwrite', category: 'work' }), false)
  notes.getState().setStatusFilter('trashed')
  assert.equal(notes.getState().permanentDeleteNote(memo.id, true), false)
  assert.equal(localStorage.getItem('az-notes'), bytes)
  assert.equal(health.getState().calculateAndSave(70, 175), null)
  assert.equal(localStorage.getItem('az-health'), '{')
  zakat.getState().setGoldWeight(2)
  assert.equal(localStorage.getItem('az-zakat-prefs'), 'null')
})

test('Storage quota failure does not report a successful save, delete a note, or replace the previous draft', t => {
  put('az-notes', [memo]); refresh()
  const fail = t.mock.method(localStorage, 'setItem', () => { throw new Error('QuotaExceededError') })
  assert.equal(notes.getState().softDeleteNote(memo.id), false)
  assert.equal(notes.getState().notes[0].trashedAt, undefined)
  assert.deepEqual(read('az-notes'), [memo])
  assert.equal(health.getState().calculateAndSave(70, 175), null)
  assert.equal(health.getState().history.length, 0)
  zakat.getState().setGoldWeight(2)
  assert.equal(zakat.getState().inputs.goldWeight, 0)
  assert.ok(zakat.getState().storageError)
  fail.mock.restore()
  assert.equal(notes.getState().softDeleteNote(memo.id), true)
  assert.equal(notes.getState().storageError, null)
})

test('BMI 70 kg / 175 cm and 154.3 lb / 68.9 in preview and save as 22.9 in metric history', () => {
  for (const [weight, height, unit] of [['৭০', '১৭৫', 'metric'], ['154.3', '68.9', 'imperial']]) {
    const kg = metricMeasurement(weight, 'weight', unit)
    const cm = metricMeasurement(height, 'height', unit)
    const preview = assessBMI(kg, cm)
    assert.deepEqual(preview, { bmi: 22.9, category: 'normal' })
    const saved = health.getState().calculateAndSave(kg, cm)
    assert.deepEqual(saved, read('az-health')[0])
    assert.equal(saved.bmi, preview.bmi); assert.equal(saved.category, preview.category)
    assert.ok(Math.abs(saved.weightKg - 70) < 0.02); assert.ok(Math.abs(saved.heightCm - 175) < 0.01)
  }
  assert.equal(read('az-health').length, 2)
})

test('BMI rejects nonfinite, empty and out-of-range values, accepts inclusive endpoints and categorizes before rounding', () => {
  for (const field of ['weight', 'height']) {
    for (const unit of ['imperial', 'metric']) {
      for (const endpoint of [BMI_FIELDS[field].min, BMI_FIELDS[field].max]) {
        near(metricMeasurement(String(fromMetric(endpoint, field, unit)), field, unit), endpoint)
        assert.equal(metricMeasurement(measurementText(endpoint, field, unit), field, unit), endpoint)
      }
    }
    for (const invalid of ['', ' ', '.', '-5', '1.2.3', '50kg', 'Infinity', '0', '4000']) {
      assert.equal(metricMeasurement(invalid, field, 'metric'), null)
    }
  }
  assert.deepEqual(assessBMI(99.96, 200), { bmi: 25, category: 'normal' })
  assert.deepEqual(bmiDisplayValue(25, rawBMI(99.96, 200)), { value: 24.99, belowCutoff: false })
  assert.deepEqual(assessBMI(64, 160), { bmi: 25, category: 'overweight' })
  assert.equal(assessBMI(100, 200).category, 'overweight')
  assert.equal(assessBMI(74, 200).category, 'normal')
  assert.equal(assessBMI(120, 200).category, 'obese')
  for (const [w, h] of [[NaN, 170], [70, Infinity], [19.99, 200], [70, 280.001], [351, 171], [70, 0]]) {
    assert.equal(assessBMI(w, h), null); assert.equal(health.getState().calculateAndSave(w, h), null)
  }
  assert.equal(localStorage.getItem('az-health'), null)
})

test('BMI history only clears on a committed write and rejects duplicate restored IDs', t => {
  const saved = health.getState().calculateAndSave(64, 160)
  const fail = t.mock.method(localStorage, 'setItem', () => { throw new Error('QuotaExceededError') })
  assert.equal(health.getState().clearHistory(), false)
  assert.deepEqual(health.getState().history, [saved])
  assert.deepEqual(read('az-health'), [saved])
  fail.mock.restore()
  assert.equal(health.getState().clearHistory(), true)
  assert.deepEqual(read('az-health'), [])
  put('az-health', [saved, saved]); refresh()
  assert.equal(health.getState().clearHistory(), false)
  assert.deepEqual(read('az-health'), [saved, saved])
})

test('Zakat accepts fractional Bengali/ASCII amounts and matching units, never repairs invalid input into money', () => {
  for (const v of ['7.5', '৭.৫', '৭.৫ ভরি', '7.50 ভরি']) assert.equal(parseZakatNumber(v, 'ভরি'), 7.5)
  assert.equal(parseZakatNumber('৭.'), 7); assert.equal(parseZakatNumber('.৫'), 0.5)
  assert.equal(parseZakatNumber('৳ ১,২৩,৪৫৬.৭৫', undefined, '৳'), 123456.75)
  for (const v of ['-৭.৫', '7.5g', '৭.৫.০', '৭,৫', '1,23', '1e3', '.', '', 'Infinity', '9'.repeat(400)]) {
    assert.equal(parseZakatNumber(v, 'ভরি'), null, v)
  }
})

test('Zakat amount fields keep invalid and unsaved text visible and invalid after blur', t => {
  const React = require('react')
  const CurrencyInput = require('@/features/zakat/components/ui/CurrencyInput').default
  let draft = null
  t.mock.method(React, 'useId', () => 'zakat-field')
  t.mock.method(React, 'useState', () => [draft, next => { draft = typeof next === 'function' ? next(draft) : next }])
  const s = zakat.getState()
  const propsOf = (element, type) => element?.type === type ? element.props
    : React.Children.toArray(element?.props?.children).map(child => propsOf(child, type)).find(Boolean)
  const view = () => CurrencyInput({ label: 'Cash', value: zakat.getState().inputs.cashInHand, onChange: n => s.setCashField('cashInHand', n) })
  const input = () => propsOf(view(), 'input')
  const change = value => input().onChange({ target: { value } })
  const invalidAfterBlur = raw => {
    assert.equal(input().value, raw)
    input().onBlur()
    assert.equal(input().value, raw)
    assert.equal(input()['aria-invalid'], true)
    assert.equal(input()['aria-describedby'], propsOf(view(), 'p').id)
  }
  assert.equal(s.setCashField('cashInHand', 75), true)
  for (const raw of ['.', '1.2.3', '1000000000']) {
    change(raw)
    invalidAfterBlur(raw)
    assert.equal(read('az-zakat-prefs').cashInHand, 75)
  }
  const write = t.mock.method(localStorage, 'setItem', () => { throw new Error('QuotaExceededError') })
  change('\u09ee\u09e6.\u09eb')
  invalidAfterBlur('\u09ee\u09e6.\u09eb')
  assert.equal(zakat.getState().inputs.cashInHand, 75)
  assert.ok(zakat.getState().storageError)
  write.mock.restore()
  assert.equal(s.setCashField('bankBalance', 5), true)
  assert.equal(zakat.getState().storageError, null)
  invalidAfterBlur('\u09ee\u09e6.\u09eb')
  change('80.50')
  assert.equal(input()['aria-invalid'], undefined)
  assert.equal(read('az-zakat-prefs').cashInHand, 80.5)
  input().onBlur()
  assert.equal(input().value, '80.5')
  change('')
  assert.equal(read('az-zakat-prefs').cashInHand, 0)
})

test('Zakat uses pure gold, selected gold/silver thresholds and unchanged holdings across unit changes', () => {
  const s = zakat.getState()
  s.setNisabMethod('gold'); s.setManualGoldPrice(100); s.setManualSilverPrice(10); s.setGoldWeight(7.5)
  const gold = zakat.getState().results
  near(gold.goldValue, 8748); near(gold.selectedNisabThreshold, 8748); near(gold.zakatDue, 218.7)
  assert.equal(gold.isEligible, true)
  s.setGoldUnit('gram'); near(zakat.getState().inputs.goldWeight, 87.48)
  s.setGoldUnit('tola'); near(zakat.getState().inputs.goldWeight, 7.5)
  near(zakat.getState().results.goldValue, gold.goldValue)
  s.setGoldPurity(22); near(zakat.getState().results.goldValue, 8748 * 22 / 24)
  assert.equal(zakat.getState().results.isEligible, false)
  s.setGoldWeight(0); s.setNisabMethod('silver'); s.setSilverWeight(52.5); s.setSilverUnit('gram')
  near(zakat.getState().inputs.silverWeight, 612.36)
  const silver = zakat.getState().results
  near(silver.silverValue, 6123.6); near(silver.selectedNisabThreshold, 6123.6); near(silver.zakatDue, 153.09)
  s.setLiabilityField('shortTermDebt', 0.01); assert.equal(zakat.getState().results.isEligible, false)
  s.setLiabilityField('shortTermDebt', 9000); assert.equal(zakat.getState().results.netWealth, 0)
  assert.equal(s.setSilverWeight(NaN), false); near(zakat.getState().inputs.silverWeight, 612.36)
})

test('Zakat reloads legacy manual prices and the full flat draft without conflating missing rates and zero liability', () => {
  const oldPrefs = { nisabMethod: 'silver', marketMode: 'manual', manualGoldPrice: 15000, manualSilverPrice: 120 }
  put('az-zakat-prefs', oldPrefs); refresh()
  const s = zakat.getState()
  assert.deepEqual(read('az-zakat-prefs'), oldPrefs)
  s.setCashField('bankBalance', 73483.2); s.setGoldWeight(0.125); s.setGoldPurity(18); s.setSilverUnit('tola')
  const draft = zakat.getState().inputs
  assert.equal(draft.manualSilverPrice, 120); assert.deepEqual(read('az-zakat-prefs'), draft)
  refresh(); assert.deepEqual(zakat.getState().inputs, draft)
  assert.equal(zakat.getState().results.calculationSource, 'manual')
  assert.equal(zakat.getState().results.isEligible, true)
  s.setManualGoldPrice(0)
  assert.equal(zakat.getState().results.canEstimate, false) // A held metal has no price.
  s.setGoldWeight(0); assert.equal(zakat.getState().results.canEstimate, true)
  s.setManualSilverPrice(0); assert.equal(zakat.getState().results.canEstimate, false) // Selected nisab needs silver.
  assert.equal(computeZakat(blank, null).isEligible, false)
})

test('Zakat cached price screens and result footer use the same rates, not manual placeholders', () => {
  assert.match(render(Disclaimer), /Cached market rates/)
  assert.doesNotMatch(render(Disclaimer), /Live Market Data|Online market rates/)
  assert.ok(render(GoldStep).includes(formatBDT(8748)))
  assert.ok(render(SilverStep).includes(formatBDT(6123.6)))
  assert.ok(render(NisabStep).includes(formatBDT(8748)))
  assert.ok(render(NisabStep).includes(formatBDT(6123.6)))
})

function marketResponse(url, quotedAt, exchangeAt = quotedAt) {
  const symbol = url.split('/').pop()
  const data = symbol === 'USD' ? { base: 'USD', rates: { BDT: 100 }, time_last_updated: Math.floor(exchangeAt / 1000) }
    : { currency: 'USD', symbol, price: symbol === 'XAU' ? 3110.34768 : 31.1034768, updatedAt: new Date(quotedAt).toISOString() }
  return { ok: true, json: async () => data }
}

function captureMarketEffects(t) {
  const React = require('react')
  const store = require('@/features/zakat/store/zakatStore')
  const { useMarketPrice } = require('@/features/zakat/hooks/useMarketPrice')
  const effects = []
  t.mock.method(React, 'useEffect', (run, deps) => effects.push({ run, deps }))
  t.mock.method(store, 'useZakatStore', select => select(zakat.getState()))
  return active => { useMarketPrice(active); return effects.splice(0) }
}

test('Zakat fresh online quote converts USD per troy ounce and has distinct cached/manual provenance', async t => {
  const quotedAt = Date.now() - 1200
  const fetcher = t.mock.method(globalThis, 'fetch', async url => marketResponse(url, quotedAt))
  const s = zakat.getState()
  s.setManualGoldPrice(1); s.setManualSilverPrice(2); s.setMarketMode('live'); s.setGoldWeight(7.5)
  await s.refreshMarket()
  assert.equal(fetcher.mock.callCount(), 3)
  const { quote, results } = zakat.getState()
  assert.equal(results.calculationSource, 'live'); assert.equal(quote.metalsAsOf, quotedAt)
  near(quote.goldPrice, 10000); near(quote.silverPrice, 100); near(results.goldValue, 874800)
  await s.refreshMarket(); assert.equal(fetcher.mock.callCount(), 3)
  assert.equal(zakat.getState().results.calculationSource, 'cached')
  await s.refreshMarket(true); assert.equal(fetcher.mock.callCount(), 6)
  navigator.onLine = false; s.stopMarketRefresh()
  assert.equal(zakat.getState().results.calculationSource, 'cached')
  s.setMarketMode('manual'); near(zakat.getState().results.goldValue, 87.48)
  assert.equal(zakat.getState().results.calculationSource, 'manual')
})

test('Zakat FX freshness expires the previous quote without cancelling a pending refresh', async t => {
  let now = Date.now()
  const expiry = Math.floor(now / 1000) * 1000 + 2000
  let exchangeAt = expiry - MARKET_FX_TTL_MS, wait = Promise.resolve(), release
  t.mock.method(Date, 'now', () => now)
  t.mock.method(globalThis, 'fetch', async url => { await wait; return marketResponse(url, now - 1200, exchangeAt) })
  const s = zakat.getState()
  s.setMarketMode('live'); await s.refreshMarket(true)
  assert.equal(zakat.getState().quote.source, 'live')
  let expire, delay
  const timer = t.mock.method(globalThis, 'setTimeout', (run, ms) => { expire = run; delay = ms; return 1 })
  captureMarketEffects(t)(true)[1].run()
  timer.mock.restore()
  assert.equal(delay, expiry - now)
  wait = new Promise(resolve => { release = resolve })
  const fetching = s.refreshMarket(true)
  now = exchangeAt = expiry
  expire()
  assert.equal(zakat.getState().quote.source, 'cached')
  assert.equal(zakat.getState().isLiveLoading, true)
  release(); await fetching
  assert.equal(zakat.getState().quote.timestamp, now)
  assert.equal(zakat.getState().quote.source, 'live')
  expire() // A stale callback must not reclassify the replacement quote.
  assert.equal(zakat.getState().quote.source, 'live')
})

test('Zakat cache-only sync preserves a pending fetch and draft errors and uses the latest cache on failure', async t => {
  const cacheKey = 'az-zakat-market-cache'
  const notify = () => window.dispatchEvent(Object.assign(new Event('storage'), { key: cacheKey }))
  const now = Date.now()
  put(cacheKey, { goldPrice: 100, silverPrice: 10, timestamp: now - 100, metalsAsOf: now - 100, exchangeAsOf: now - MARKET_FX_TTL_MS - 100 })
  notify()
  let release
  const wait = new Promise(resolve => { release = resolve })
  const fetcher = t.mock.method(globalThis, 'fetch', async () => { await wait; return { ok: false } })
  const s = zakat.getState()
  s.setMarketMode('live')
  const fetching = s.refreshMarket()
  assert.equal(fetcher.mock.callCount(), 3, 'a recent download with expired FX must not short-circuit the refresh')
  const write = t.mock.method(localStorage, 'setItem', () => { throw new Error('QuotaExceededError') })
  assert.equal(s.setMarketMode('manual'), false)
  write.mock.restore()
  const { inputs, reloadRevision, storageError } = zakat.getState()
  assert.ok(storageError)
  const replacement = { goldPrice: 120, silverPrice: 13, timestamp: now }
  put(cacheKey, replacement); notify()
  assert.equal(zakat.getState().isLiveLoading, true)
  assert.equal(zakat.getState().inputs, inputs)
  assert.equal(zakat.getState().reloadRevision, reloadRevision)
  assert.equal(zakat.getState().storageError, storageError)
  assert.equal(zakat.getState().quote.goldPrice, replacement.goldPrice)
  release(); await fetching
  assert.equal(zakat.getState().results.calculationSource, 'cached')
  assert.equal(zakat.getState().quote.goldPrice, replacement.goldPrice)
})

test('Zakat offline, stale cache, invalid cache and incomplete provider data never become live quotes', async t => {
  const fetcher = t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => ({ price: 0 }) }))
  navigator.onLine = false
  const s = zakat.getState()
  s.setManualSilverPrice(99); s.setMarketMode('live'); s.setCashField('cashInHand', 200000)
  await s.refreshMarket(true)
  assert.equal(fetcher.mock.callCount(), 0); assert.equal(zakat.getState().results.calculationSource, 'unavailable')
  assert.equal(zakat.getState().results.canEstimate, false)
  put('az-zakat-market-cache', { goldPrice: 100, silverPrice: 10, timestamp: past }); refresh()
  await s.refreshMarket(true)
  assert.equal(fetcher.mock.callCount(), 0); assert.equal(zakat.getState().quote.timestamp, past)
  assert.equal(zakat.getState().results.calculationSource, 'cached'); assert.equal(zakat.getState().results.canEstimate, true)
  navigator.onLine = true
  const stale = await fetchMarketPrices(true)
  assert.equal(stale.source, 'cached'); assert.equal(stale.timestamp, past)
  put('az-zakat-market-cache', { goldPrice: -10, silverPrice: 0, timestamp: Date.now() }); refresh()
  assert.equal(await fetchMarketPrices(true), null)
  put('az-zakat-market-cache', { goldPrice: 100, silverPrice: 10, timestamp: Date.now() + 99999 }); navigator.onLine = false
  assert.equal(await fetchMarketPrices(), null)
})

test('Zakat delays old observations and restarts after a same-mode restore without accepting a late response', async t => {
  let release
  let wait = Promise.resolve()
  const quotes = t.mock.method(globalThis, 'fetch', async url => {
    await wait // Simulate a response already in flight even when the transport ignores abort.
    return marketResponse(url, past)
  })
  const effects = captureMarketEffects(t)
  const s = zakat.getState()
  s.setMarketMode('live'); await s.refreshMarket(true)
  assert.equal(zakat.getState().results.calculationSource, 'delayed')
  assert.equal(zakat.getState().quote.metalsAsOf, past)
  const before = effects(true)[0]
  wait = new Promise(resolve => { release = resolve })
  const fetching = s.refreshMarket(true)
  assert.equal(quotes.mock.callCount(), 6)
  const replacement = { ...blank, marketMode: 'live', manualGoldPrice: 57, manualSilverPrice: 4.3, goldWeight: 3 }
  put('az-zakat-prefs', replacement); localStorage.removeItem('az-zakat-market-cache'); refresh()
  release(); await fetching
  assert.deepEqual(zakat.getState().inputs, replacement)
  assert.equal(zakat.getState().results.calculationSource, 'unavailable')
  assert.equal(zakat.getState().isLiveLoading, false)
  assert.equal(localStorage.getItem('az-zakat-market-cache'), null)
  const after = effects(true)[0]
  assert.notDeepEqual(after.deps, before.deps)
  const settled = new Promise(resolve => {
    const unsubscribe = zakat.subscribe(s => { if (!s.isLiveLoading) { unsubscribe(); resolve() } })
    t.after(unsubscribe)
  })
  t.after(after.run())
  assert.equal(quotes.mock.callCount(), 9)
  await settled
  assert.equal(zakat.getState().results.calculationSource, 'delayed')
})

test('Zakat offline, panel cleanup and a committed mode change stop late quotes before writing cache', async t => {
  let wait, release
  const signals = []
  t.mock.method(globalThis, 'fetch', async (url, { signal }) => {
    signals.push(signal)
    await wait
    return marketResponse(url, Date.now() - 1200)
  })
  const effects = captureMarketEffects(t)
  const s = zakat.getState()
  s.setMarketMode('live')
  for (const reason of ['offline', 'cleanup', 'mode']) {
    navigator.onLine = true
    wait = new Promise(resolve => { release = resolve })
    const fetching = s.refreshMarket(true)
    const cleanup = effects(true)[0].run()
    if (reason === 'offline') { navigator.onLine = false; window.dispatchEvent(new Event('offline')) }
    if (reason === 'cleanup') {
      cleanup()
      assert.deepEqual(effects(false).map(effect => effect.run()), [undefined, undefined])
      window.dispatchEvent(new Event('online'))
    }
    if (reason === 'mode') assert.equal(s.setMarketMode('manual'), true)
    assert.ok(signals.splice(0).every(signal => signal.aborted), reason)
    assert.equal(zakat.getState().isLiveLoading, false)
    release(); await fetching
    assert.equal(zakat.getState().quote, null)
    assert.equal(localStorage.getItem('az-zakat-market-cache'), null)
    if (reason !== 'cleanup') cleanup()
  }
})
