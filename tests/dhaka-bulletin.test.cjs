const assert = require('node:assert/strict')
const test = require('node:test')
const { DAM_URL, DHAKA_MARKET, parseDhakaRetailBulletin } = require('../services/market-provider/dhaka-bulletin.cjs')
const { MAX_PRICE_PAISA } = require('../src/features/market/catalog.ts')
const { validateMarketFeed } = require('../src/features/market/feed.ts')

const NOW = Date.parse('2026-12-06T08:22:00Z')
const heading = (date = '০৩-১২-২০২৬', kind = 'খুচরা', city = 'ঢাকা মহানগরীর') => `${city} আজকের (${date}) তারিখের বাজারদর (${kind}):`
const title = text => `<h3 class="report block-widget-title" data-text=">">${text}</h3>`
const renderer = encoded => `<rt-renderer data-demo="a > b" encoded-content="${encoded}"><div>SSR fallback text</div></rt-renderer>`
const content = inside => `<div class="block-widget-content">${inside}</div>`
const encode = markup => Buffer.from(markup, 'utf8').toString('base64')
const widget = (encoded, text = heading()) => `${title(text)}\n${content(renderer(encoded))}`
const marquee = inside => `<marquee class="custom-marquee" behavior="scroll">${inside}</marquee>`
const page = (body, text) => widget(encode(marquee(`<p>${body}</p>`)), text)
const row = (label, unit, range, change = '≃ ০.০০ %') => `<span>${label}(${unit}) : ${range}</span><span style="color: gray">${change}</span>`
const potato = (range = '৩১ - ৩৬', unit = 'প্রতি কেজি') => row('সবজি - আলু ', unit, range)
const bangla = number => String(number).replace(/\d/g, digit => '০১২৩৪৫৬৭৮৯'[digit])

const SOURCE_ROWS = [
  ['চাল স্বর্না-মোটা', 'প্রতি কেজি', 'item-dam-rice-swarna-coarse', 'kg'],
  ['পাজাম, ব্রি ধান ২৮, ব্রি ধান ২৯ - মাঝারি ', 'প্রতি কেজি', 'item-dam-rice-pajam-bri-28-29-medium', 'kg'],
  ['জিরাশাইল-শম্পা কাটারি (সরু) ', 'প্রতি কেজি', 'item-dam-rice-jirashail-shampa-katari-fine', 'kg'],
  ['ব্রি ধান ৩৪ - সুগন্ধী', 'প্রতি কেজি', 'item-dam-rice-bri-34-aromatic', 'kg'],
  ['আটা-খোলা ', 'প্রতি কেজি', 'item-dam-wheat-flour-loose', 'kg'],
  ['মসুর - মোটা ', 'প্রতি কেজি', 'item-dam-lentil-coarse', 'kg'],
  ['মুগ -মোটা ', 'প্রতি কেজি', 'item-dam-mung-coarse', 'kg'],
  ['ছোলা', 'প্রতি কেজি', 'item-dam-chickpeas', 'kg'],
  ['সয়াবিন-খোলা', '১ লিটার', 'item-dam-soybean-oil-loose', 'litre'],
  ['পামওয়েল - খোলা', '১ লিটার', 'item-dam-palm-oil-loose', 'litre'],
  ['সয়াবিন - ১ লিটার বোতল ', 'প্রতি লিটার', 'item-dam-soybean-oil-bottled-1l', 'litre'],
  ['সরিষা - খোলা', '১ লিটার', 'item-dam-mustard-oil-loose', 'litre'],
  ['চিনি - আমদানীকৃত(সাদা-খোলা) ', 'প্রতি কেজি', 'item-dam-sugar-imported-white-loose', 'kg'],
  ['পেঁয়াজ - দেশী ', 'প্রতি কেজি', 'onion-local', 'kg'],
  ['মসলা - রসুন - দেশি', 'প্রতি কেজি', 'garlic-local', 'kg'],
  ['মসলা - রসুন - চায়না', 'প্রতি কেজি', 'item-dam-garlic-chinese', 'kg'],
  ['মসলা - আদা - আমদানীকৃত', 'প্রতি কেজি', 'item-dam-ginger-imported', 'kg'],
  ['মসলা - কাঁচা মরিচ', 'প্রতি কেজি', 'green-chilli', 'kg'],
  ['সবজি - আলু ', 'প্রতি কেজি', 'potato', 'kg'],
  ['সবজি - বেগুন', 'প্রতি কেজি', 'item-dam-eggplant', 'kg'],
  ['সবজি - কাঁচা পেঁপে ', 'প্রতি কেজি', 'item-dam-green-papaya', 'kg'],
  ['সবজি মিষ্টি কুমড়া ', 'প্রতি কেজি', 'item-dam-sweet-pumpkin', 'kg'],
  ['সবজি - লাউ ', 'প্রতিটি', 'item-dam-bottle-gourd', 'piece'],
  ['সবজি - শসা ', 'প্রতি কেজি', 'item-dam-cucumber', 'kg'],
  ['মাছ - রুই(১.৫ কেজি হতে ৪ কেজি) ', 'প্রতি কেজি', 'item-dam-rohu-1-5-4kg', 'kg'],
  ['মাছ - কাতল(১.৫ কেজি হতে ৪ কেজি) ', 'প্রতি কেজি', 'item-dam-catla-1-5-4kg', 'kg'],
  ['মাছ - পাঙ্গাস(চাষের)', 'প্রতি কেজি', 'item-dam-pangas-farmed', 'kg'],
  ['মাছ - তেলাপিয়া(চাষের)', 'প্রতি কেজি', 'item-dam-tilapia-farmed', 'kg'],
  ['মোরগ/মুরগী - ব্রয়লার', 'প্রতি কেজি', 'item-dam-chicken-broiler', 'kg'],
  ['মোরগ/মুরগী - কক/সোনালী', 'প্রতি কেজি', 'item-dam-chicken-cock-sonali', 'kg'],
  ['মোরগ/মুরগী - সোনালী(কালারবার্ড/হাইব্রিড)', 'প্রতি কেজি', 'item-dam-chicken-sonali-hybrid', 'kg'],
  ['মাংস - গরু', 'প্রতি কেজি', 'beef', 'kg'],
  ['মাংস - ছাগল', 'প্রতি কেজি', 'item-dam-goat-meat', 'kg'],
  ['ডিম - ফার্ম সাদা/লাল ', 'প্রতিটি', 'item-dam-farm-eggs-white-red', 'piece'],
  ['ফল - কলা(সাগর)', 'প্রতি ৪ টি', 'item-dam-banana-sagar', 'four'],
]

const completeBody = SOURCE_ROWS.map(([label, unit], i) => {
  const low = 100 + i, high = i === 10 ? String(low) : `${low}.37`
  return row(label, unit, `${bangla(low)} - ${bangla(high)}`, i % 2 ? '▼ −১.৭৫ %' : '≃ ০.০০ %') + (i === 3 ? '' : ' | ')
}).join('')

test('maps all 35 official identities from a synthetic retail marquee to a valid v2 candidate', () => {
  const { observedOn, snapshot, skippedLabels, complete } = parseDhakaRetailBulletin(page(completeBody), NOW)
  assert.equal(observedOn, '2026-12-03')
  assert.equal(complete, true)
  assert.deepEqual(skippedLabels, [])
  assert.equal(snapshot.version, 2)
  assert.equal(Object.hasOwn(snapshot, 'publishedAt'), false)
  assert.deepEqual(DHAKA_MARKET, {
    id: 'dhaka-metropolitan', nameBn: 'ঢাকা মহানগরী', nameEn: 'Dhaka Metropolitan City',
    districtBn: 'ঢাকা (মহানগরী)', districtEn: 'Dhaka (metro area)',
  })
  assert.deepEqual(snapshot.markets, [DHAKA_MARKET])
  assert.equal(DAM_URL, 'https://dam.gov.bd/')
  assert.equal(snapshot.metals, null)

  const expectedPrices = SOURCE_ROWS.map(([, , id, unit], i) => ({
    id, unit, lowPaisa: (100 + i) * 100, highPaisa: (100 + i) * 100 + (i === 10 ? 0 : 37),
  }))
  assert.deepEqual(snapshot.retailReports, [{ kind: 'retail', marketId: DHAKA_MARKET.id, observedOn, sourceUrl: DAM_URL, prices: expectedPrices }])
  assert.equal(snapshot.retailReports[0].prices.length, 35)

  assert.deepEqual(snapshot.categories.map(category => category.id), ['fish', 'fruits'])
  assert.deepEqual(snapshot.products.map(({ id, units }) => [id, units]), expectedPrices.filter(({ id }) => id.startsWith('item-dam-')).map(({ id, unit }) => [id, [unit]]))
  assert.equal(snapshot.products.length, 30)
  assert.ok(snapshot.products.every(product => product.bn && product.en && !Object.hasOwn(product, 'imageUrl')))
  assert.ok(validateMarketFeed({ ...snapshot, publishedAt: new Date(NOW).toISOString() }, NOW))
})

test('uses percent, span and block boundaries without requiring pipes or splitting formatting spans', () => {
  const input = widget(encode(marquee([
    '<p><span>সবজি – আ<b>লু</b>(প্রতি&nbsp;<span>কেজি</span>) : ৩<span>১</span>&ndash;<span>৩</span>৬</span>',
    '<span>পেঁয়াজ — দেশি(১ কেজি) : ৪১ − ৪২.৫</span></p>',
    '<p>মসলা - রসুন - দেশী (প্রতি কেজি) : ৬১ - ৬২ ≃ ০.০০ %',
    'মসলা - কাঁচা মরিচ(প্রতি কেজি) : ৭১ - ৭২</p><div>মাংস - গরু(প্রতি কেজি) : ১২৩ - ১২৪</div>',
  ].join(''))))
  const result = parseDhakaRetailBulletin(input, NOW)
  assert.deepEqual(result.snapshot.retailReports[0].prices, [
    { id: 'onion-local', unit: 'kg', lowPaisa: 4100, highPaisa: 4250 },
    { id: 'garlic-local', unit: 'kg', lowPaisa: 6100, highPaisa: 6200 },
    { id: 'green-chilli', unit: 'kg', lowPaisa: 7100, highPaisa: 7200 },
    { id: 'potato', unit: 'kg', lowPaisa: 3100, highPaisa: 3600 },
    { id: 'beef', unit: 'kg', lowPaisa: 12300, highPaisa: 12400 },
  ])
  assert.equal(result.complete, false)
  assert.deepEqual(result.snapshot.products, [])
  assert.deepEqual(result.snapshot.categories, [])
})

test('keeps different oil packs distinct and only registers observed grades and categories', () => {
  const input = [
    row('সয়াবিন&nbsp;&mdash;&nbsp;১ লিটার বোতল ', 'প্রতি লিটার', '২০৩.১&nbsp;&#8722;&nbsp;২০৪.০৯'),
    row('সয়াবিন-খোলা', '১লিটার', '১৯০-১৯৪'),
    row('সয়াবিন - ২ লিটার বোতল ', 'প্রতি লিটার', '১৯৮-২০০'),
    row('মাছ - রুই(১.৫ কেজি হতে ৩ কেজি) ', 'প্রতি কেজি', '৩৬৭-৩৯৯'),
  ].join(' | ')
  const result = parseDhakaRetailBulletin(page(input), NOW)
  assert.equal(result.complete, false)
  assert.deepEqual(result.skippedLabels, ['সয়াবিন - ২ লিটার বোতল', 'মাছ - রুই(১.৫ কেজি হতে ৩ কেজি)'])
  assert.deepEqual(result.snapshot.retailReports[0].prices, [
    { id: 'item-dam-soybean-oil-loose', unit: 'litre', lowPaisa: 19000, highPaisa: 19400 },
    { id: 'item-dam-soybean-oil-bottled-1l', unit: 'litre', lowPaisa: 20310, highPaisa: 20409 },
  ])
  assert.deepEqual(result.snapshot.products.map(({ id }) => id), ['item-dam-soybean-oil-loose', 'item-dam-soybean-oil-bottled-1l'])
  assert.deepEqual(result.snapshot.categories, [])

  const extra = parseDhakaRetailBulletin(page(`${completeBody}${row('নতুন সবজি', 'প্রতি কেজি', '৪৯ - ৫৯')}`), NOW)
  assert.equal(extra.snapshot.retailReports[0].prices.length, 35)
  assert.equal(extra.complete, false)
  assert.deepEqual(extra.skippedLabels, ['নতুন সবজি'])
})

test('uses the actual Dhaka calendar date, allowing older dates but not rollover or a future day', () => {
  const atMidnight = Date.parse('2026-12-02T18:00:00Z')
  const markup = page(potato(), 'ঢাকা মহানগরীর&nbsp;আজকের (3 &ndash; ১২ &ndash; ২০২৬) তারিখের বাজার দর (খুচরা) :')
  assert.equal(parseDhakaRetailBulletin(markup, atMidnight).observedOn, '2026-12-03')
  assert.throws(() => parseDhakaRetailBulletin(markup, atMidnight - 1), /future observation date/)
  assert.equal(parseDhakaRetailBulletin(page(potato(), heading('২৯-২-২০২৪')), NOW).observedOn, '2024-02-29')
  for (const date of ['২৯-০২-২০২৬', '৩১-১১-২০২৬', '০০-১২-২০২৬', '১১-১৩-২০২৬']) {
    assert.throws(() => parseDhakaRetailBulletin(page(potato(), heading(date)), NOW), /invalid observation date/, date)
  }
  assert.throws(() => parseDhakaRetailBulletin(page(potato(), heading('০৭-১২-২০২৬')), NOW), /future observation date/)
})

test('ignores wholesale, other cities, comments, scripts and styles even with matching product text', () => {
  const decoy = page(potato('১ - ১'))
  const wholesale = page(potato('২ - ২'), heading(undefined, 'পাইকারি')).replace('SSR fallback text', decoy)
  const otherCity = page(potato('৩ - ৩'), heading(undefined, 'খুচরা', 'রাজশাহী মহানগরীর'))
  const inert = `<!-- ${decoy} --><script>let decoy = '${decoy}'</script><style>${decoy}</style><template>${decoy}</template>`
  const body = `<!-- ${potato('১ - ১')} --><script>${potato('২ - ২')}</script><style>${potato('৩ - ৩')}</style>${potato()}`
  const genuine = page(body).replace('</h3>\n', '</h3>\n<!-- keep this next widget adjacent -->\n')
  const html = `${inert}<section>${otherCity}</section><section>${genuine}</section><section>${wholesale}</section>`
  assert.deepEqual(parseDhakaRetailBulletin(html, NOW).snapshot.retailReports[0].prices, [
    { id: 'potato', unit: 'kg', lowPaisa: 3100, highPaisa: 3600 },
  ])
  assert.throws(() => parseDhakaRetailBulletin(`${inert}${otherCity}${wholesale}`, NOW), /missing the Dhaka Metropolitan retail heading/)
})

test('rejects missing, detached, ambiguous and malformed widget scopes without falling through', () => {
  const valid = page(potato())
  const encoded = encode(marquee(potato()))
  const wrong = heading(undefined, 'পাইকারি')
  for (const [input, error] of [
    [`<section>${title(heading())}</section>${content(renderer(encoded))}`, /unclosed retail widget/],
    [`${title(heading())}${widget(encoded, wrong)}`, /adjacent to the retail heading/],
    [valid.replace('<div class="block-widget-content">', '<div class="block-widget-content-copy">'), /adjacent to the retail heading/],
    [valid.replace('block-widget-title', 'not-a-block-widget-title'), /missing the Dhaka Metropolitan retail heading/],
    [valid + valid, /duplicate retail heading/],
    [`${title(heading())}${content(renderer(encoded) + renderer(encoded))}`, /expected one rt-renderer/],
    [valid.replace(' encoded-content=', ' encoded-content="AAAA" encoded-content='), /expected one rt-renderer/],
    [valid.replace(/encoded-content="([^"]*)"/, 'encoded-content=$1'), /expected one rt-renderer/],
    [valid.replace('</rt-renderer>', ''), /unclosed retail widget or renderer/],
    [widget(encode(`${marquee(potato())}${marquee(potato())}`)), /multiple marquees/],
    [widget(encode(`<p>${potato()}</p>`)), /outside the retail marquee/],
    [widget(encode(`<marquee>${potato()}`)), /unclosed retail marquee/],
  ]) assert.throws(() => parseDhakaRetailBulletin(input, NOW), error)
})

test('throws on duplicate known prices, wrong units, malformed rows and reversed or out-of-bounds ranges', () => {
  const duplicate = `${row('পেঁয়াজ - দেশী ', 'প্রতি কেজি', '১৮-১৯')}${row('পেঁয়াজ&mdash;দেশি', '১ কেজি', '২০-২৭')}`
  assert.throws(() => parseDhakaRetailBulletin(page(duplicate), NOW), /duplicate price for onion-local/)
  for (const malformed of ['৫০', '১০ -', '১,২০০ - ১৬০০', '১.০০০ - ৩', '-১ - ২', '১ - ২oops']) {
    assert.throws(() => parseDhakaRetailBulletin(page(potato(malformed)), NOW), /malformed price row 1/, malformed)
  }
  for (const invalid of ['০.০০ - ১', '৩০.০১ - ৩০', '১ - ১০০০০০০০.০১', '১ - ৯০০৭১৯৯২৫৪৭৪০৯৯১']) {
    assert.throws(() => parseDhakaRetailBulletin(page(potato(invalid)), NOW), /invalid price range in row 1/, invalid)
  }
  assert.throws(() => parseDhakaRetailBulletin(page(potato('২৫ - ২৯', 'প্রতি ৫০০ গ্রাম')), NOW), /invalid unit.*potato/)
  assert.throws(() => parseDhakaRetailBulletin(page(potato('২৫ - ২৯', 'প্রতি লিটার')), NOW), /invalid unit.*potato/)
  assert.throws(() => parseDhakaRetailBulletin(page(row('ফল - কলা(সাগর)', 'প্রতিটি', '৯-১৫')), NOW), /invalid unit.*banana-sagar/)
  assert.throws(() => parseDhakaRetailBulletin(page(`${potato()} সবজি - আলু (প্রতি কেজি) : নেই`), NOW), /malformed price row 2/)
  assert.throws(() => parseDhakaRetailBulletin(page('▲ ১.৫০ %'), NOW), /percentage without a preceding price row/)
  assert.throws(() => parseDhakaRetailBulletin(page(''), NOW), /missing price rows/)
  assert.equal(parseDhakaRetailBulletin(page(potato('১ - ১০০০০০০০.০০')), NOW).snapshot.retailReports[0].prices[0].highPaisa, MAX_PRICE_PAISA)
})

test('bounds the input, requires valid Base64 and UTF-8, and limits rows and text length', () => {
  assert.throws(() => parseDhakaRetailBulletin(Buffer.alloc(1), NOW), /must be UTF-8 HTML text/)
  assert.throws(() => parseDhakaRetailBulletin('ঢ'.repeat(Math.ceil(4 * 1024 * 1024 / 3)), NOW), /4 MiB UTF-8 limit/)
  assert.throws(() => parseDhakaRetailBulletin(widget('A!=='), NOW), /invalid Base64 widget/)
  assert.throws(() => parseDhakaRetailBulletin(widget(Buffer.from([0xf0, 0x9f]).toString('base64')), NOW), /not valid UTF-8/)
  assert.throws(() => parseDhakaRetailBulletin(widget(encode(' '.repeat(128 * 1024 + 1))), NOW), /widget exceeds the size limit/)
  assert.throws(() => parseDhakaRetailBulletin(page(`${'অ'.repeat(260)}(প্রতি কেজি) : ১-২`), NOW), /price row exceeds the length limit/)
  const rows = Array.from({ length: 129 }, (_, i) => row(`অজানা ${i}`, 'প্রতি কেজি', '১-২')).join(' | ')
  assert.throws(() => parseDhakaRetailBulletin(page(rows), NOW), /too many price rows/)
})
