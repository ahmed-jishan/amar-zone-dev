const { Buffer } = require('node:buffer')
const { TextDecoder } = require('node:util')
const { dhakaDay, isBuiltInProduct, MAX_PRICE_PAISA, validUnit } = require('../../src/features/market/catalog')

const DAM_URL = 'https://dam.gov.bd/'
const DHAKA_MARKET = Object.freeze({
  id: 'dhaka-metropolitan', nameBn: 'ঢাকা মহানগরী', nameEn: 'Dhaka Metropolitan City',
  districtBn: 'ঢাকা (মহানগরী)', districtEn: 'Dhaka (metro area)',
})

const MAX_HTML_BYTES = 4 * 1024 * 1024
const MAX_WIDGET_BYTES = 128 * 1024
const MAX_ROWS = 128
const MAX_ROW_LENGTH = 256
const HTML_SPACE = /[\t\n\f\r ]/
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])
const RAW_TAGS = new Set(['script', 'style', 'title', 'textarea', 'iframe', 'xmp', 'noscript', 'noembed', 'noframes'])
const IGNORED_TAGS = new Set([...RAW_TAGS, 'head', 'template', 'svg', 'math'])
const ENTITIES = new Map(Object.entries({
  amp: '&', apos: "'", quot: '"', lt: '<', gt: '>', nbsp: '\u00a0', ensp: '\u2002', emsp: '\u2003',
  thinsp: '\u2009', ZeroWidthSpace: '\u200b', zwnj: '\u200c', zwj: '\u200d',
  ndash: '\u2013', mdash: '\u2014', minus: '\u2212', hyphen: '\u2010',
  vert: '|', verbar: '|', VerticalLine: '|', percnt: '%', colon: ':', sol: '/', simeq: '\u2243', asymp: '\u2248',
}))
const BLOCKS = new Set(['br', 'div', 'p', 'li', 'tr', 'section'])
const SPAN_END = '\x01'
const BLOCK_END = '\x02'

const TITLE = /^ঢাকা মহানগরীর আজকের *\( *(\d{1,2}) *- *(\d{1,2}) *- *(20\d{2}) *\) *তারিখের বাজার *দর *\( *খুচরা *\) *:?$/u
const DIGIT = '[0-9০-৯]'
const BDT = `${DIGIT}+(?:\\.${DIGIT}{1,2})?`
const ROW = new RegExp(`^([^:]+?) *\\(([^():]+)\\) *: *(${BDT}) *- *(${BDT})$`, 'u')
const CHANGE = new RegExp(`[≃≈▲▼][ \\x01]*[+-]?[ \\x01]*${DIGIT}+(?:\\.${DIGIT}+)?[ \\x01]*%`, 'u')
const UNITS = new Map([
  ['প্রতিকেজি', 'kg'], ['কেজি', 'kg'], ['1কেজি', 'kg'], ['প্রতি1কেজি', 'kg'],
  ['প্রতিলিটার', 'litre'], ['লিটার', 'litre'], ['1লিটার', 'litre'], ['প্রতি1লিটার', 'litre'],
  ['প্রতিটি', 'piece'], ['1টি', 'piece'], ['প্রতি1টি', 'piece'],
  ['প্রতি4টি', 'four'], ['4টি', 'four'], ['প্রতিহালি', 'four'], ['হালি', 'four'],
  ['প্রতিডজন', 'dozen'], ['ডজন', 'dozen'], ['প্রতি12টি', 'dozen'], ['12টি', 'dozen'],
])

const CATEGORIES = [
  { id: 'fish', bn: 'মাছ', en: 'Fish' },
  { id: 'fruits', bn: 'ফল', en: 'Fruit' },
]

// Exact DAM grades and pack sizes use stable IDs, independent of source spelling or row order.
const CATALOGUE = [
  ['চাল স্বর্না-মোটা', 'item-dam-rice-swarna-coarse', 'kg', 'স্বর্ণা চাল (মোটা)', 'Swarna rice (coarse)', 'staples'],
  ['পাজাম, ব্রি ধান ২৮, ব্রি ধান ২৯ - মাঝারি', 'item-dam-rice-pajam-bri-28-29-medium', 'kg', 'পাজাম, ব্রি ধান ২৮ ও ২৯ (মাঝারি চাল)', 'Pajam / BRRI dhan 28 / 29 rice (medium)', 'staples'],
  ['জিরাশাইল-শম্পা কাটারি (সরু)', 'item-dam-rice-jirashail-shampa-katari-fine', 'kg', 'জিরাশাইল ও শম্পা কাটারি চাল (সরু)', 'Jirashail / Shampa Katari rice (fine)', 'staples'],
  ['ব্রি ধান ৩৪ - সুগন্ধী', 'item-dam-rice-bri-34-aromatic', 'kg', 'ব্রি ধান ৩৪ (সুগন্ধি চাল)', 'BRRI dhan 34 rice (aromatic)', 'staples'],
  ['আটা-খোলা', 'item-dam-wheat-flour-loose', 'kg', 'আটা (খোলা)', 'Wheat flour (loose)', 'staples'],
  ['মসুর - মোটা', 'item-dam-lentil-coarse', 'kg', 'মসুর ডাল (মোটা)', 'Lentils (coarse)', 'staples'],
  ['মুগ -মোটা', 'item-dam-mung-coarse', 'kg', 'মুগ ডাল (মোটা)', 'Mung dal (coarse)', 'staples'],
  ['ছোলা', 'item-dam-chickpeas', 'kg', 'ছোলা', 'Chickpeas', 'staples'],
  ['সয়াবিন-খোলা', 'item-dam-soybean-oil-loose', 'litre', 'সয়াবিন তেল (খোলা)', 'Soybean oil (loose)', 'pantry'],
  ['পামওয়েল - খোলা', 'item-dam-palm-oil-loose', 'litre', 'পাম তেল (খোলা)', 'Palm oil (loose)', 'pantry'],
  ['সয়াবিন - ১ লিটার বোতল', 'item-dam-soybean-oil-bottled-1l', 'litre', 'সয়াবিন তেল (১ লিটার বোতল)', 'Soybean oil (1 L bottle)', 'pantry'],
  ['সরিষা - খোলা', 'item-dam-mustard-oil-loose', 'litre', 'সরিষার তেল (খোলা)', 'Mustard oil (loose)', 'pantry'],
  ['চিনি - আমদানীকৃত(সাদা-খোলা)', 'item-dam-sugar-imported-white-loose', 'kg', 'আমদানি করা সাদা চিনি (খোলা)', 'Imported white sugar (loose)', 'pantry'],
  ['পেঁয়াজ - দেশী', 'onion-local', 'kg'],
  ['মসলা - রসুন - দেশি', 'garlic-local', 'kg'],
  ['মসলা - রসুন - চায়না', 'item-dam-garlic-chinese', 'kg', 'চীনা রসুন', 'Chinese garlic', 'produce'],
  ['মসলা - আদা - আমদানীকৃত', 'item-dam-ginger-imported', 'kg', 'আমদানি করা আদা', 'Imported ginger', 'produce'],
  ['মসলা - কাঁচা মরিচ', 'green-chilli', 'kg'],
  ['সবজি - আলু', 'potato', 'kg'],
  ['সবজি - বেগুন', 'item-dam-eggplant', 'kg', 'বেগুন', 'Eggplant', 'produce'],
  ['সবজি - কাঁচা পেঁপে', 'item-dam-green-papaya', 'kg', 'কাঁচা পেঁপে', 'Green papaya', 'produce'],
  ['সবজি মিষ্টি কুমড়া', 'item-dam-sweet-pumpkin', 'kg', 'মিষ্টি কুমড়া', 'Sweet pumpkin', 'produce'],
  ['সবজি - লাউ', 'item-dam-bottle-gourd', 'piece', 'লাউ', 'Bottle gourd', 'produce'],
  ['সবজি - শসা', 'item-dam-cucumber', 'kg', 'শসা', 'Cucumber', 'produce'],
  ['মাছ - রুই(১.৫ কেজি হতে ৪ কেজি)', 'item-dam-rohu-1-5-4kg', 'kg', 'রুই (১.৫ থেকে ৪ কেজি)', 'Rohu (1.5 to 4 kg fish)', 'fish'],
  ['মাছ - কাতল(১.৫ কেজি হতে ৪ কেজি)', 'item-dam-catla-1-5-4kg', 'kg', 'কাতল (১.৫ থেকে ৪ কেজি)', 'Catla (1.5 to 4 kg fish)', 'fish'],
  ['মাছ - পাঙ্গাস(চাষের)', 'item-dam-pangas-farmed', 'kg', 'পাঙ্গাস (চাষের)', 'Pangas (farmed)', 'fish'],
  ['মাছ - তেলাপিয়া(চাষের)', 'item-dam-tilapia-farmed', 'kg', 'তেলাপিয়া (চাষের)', 'Tilapia (farmed)', 'fish'],
  ['মোরগ/মুরগী - ব্রয়লার', 'item-dam-chicken-broiler', 'kg', 'ব্রয়লার মুরগি', 'Broiler chicken', 'proteins'],
  ['মোরগ/মুরগী - কক/সোনালী', 'item-dam-chicken-cock-sonali', 'kg', 'কক/সোনালী মুরগি', 'Cock / Sonali chicken', 'proteins'],
  ['মোরগ/মুরগী - সোনালী(কালারবার্ড/হাইব্রিড)', 'item-dam-chicken-sonali-hybrid', 'kg', 'সোনালী মুরগি (কালারবার্ড/হাইব্রিড)', 'Sonali chicken (color bird / hybrid)', 'proteins'],
  ['মাংস - গরু', 'beef', 'kg'],
  ['মাংস - ছাগল', 'item-dam-goat-meat', 'kg', 'ছাগলের মাংস', 'Goat meat', 'proteins'],
  ['ডিম - ফার্ম সাদা/লাল', 'item-dam-farm-eggs-white-red', 'piece', 'ফার্মের ডিম (সাদা ও লাল)', 'Farm eggs (white / brown)', 'proteins'],
  ['ফল - কলা(সাগর)', 'item-dam-banana-sagar', 'four', 'সাগর কলা', 'Sagar bananas', 'fruits'],
].map(([label, id, unit, bn, en, categoryId]) => ({ label, id, unit, bn, en, categoryId }))

function fail(message) {
  throw new Error(`DAM Dhaka retail bulletin: ${message}`)
}

function normalizeText(text) {
  return text.normalize('NFC').replace(/[\u200c\u200d]/g, '').replace(/[\s\u200b]+/g, ' ')
    .replace(/[\u2010-\u2015\u2212\ufe63\uff0d]/g, '-').replace(/\uff1a/g, ':').trim()
}

const latinDigits = text => text.replace(/[০-৯]/g, digit => String(digit.charCodeAt(0) - 0x09e6))
const labelKey = label => latinDigits(normalizeText(label)).replace(/ *([-\/(),]) */g, '$1')
  .replace(/স্বর্না/g, 'স্বর্ণা').replace(/দেশী/g, 'দেশি').replace(/আমদানীকৃত/g, 'আমদানিকৃত')
  .replace(/মুরগী/g, 'মুরগি').replace(/সুগন্ধী/g, 'সুগন্ধি').replace(/^সবজি-? *মিষ্টি কুমড়া$/u, 'সবজি মিষ্টি কুমড়া')
const BY_LABEL = new Map(CATALOGUE.map(product => [labelKey(product.label), product]))

function decodeEntities(value) {
  return value.replace(/&(#(?:[0-9]+|[xX][0-9a-fA-F]+)|[a-zA-Z][a-zA-Z0-9]*);/g, (entity, key) => {
    if (key[0] !== '#') return ENTITIES.get(key) ?? entity
    const point = key[1].toLowerCase() === 'x' ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1))
    return point > 0 && point <= 0x10ffff && (point < 0xd800 || point > 0xdfff) ? String.fromCodePoint(point) : '\ufffd'
  })
}

// Tokenize the portal's explicit widget tags only; keep ancestry without building a DOM or recovering a malformed scope.
function walkHtml(html, { open, text, close }) {
  const stack = []
  const tagStart = /<(\/?)([a-z][a-z0-9:_.-]*)(?=[\t\n\f\r />])/iy
  const attribute = /([^\t\n\f\r "'=<>/]+)(?:[\t\n\f\r ]*=[\t\n\f\r ]*(?:"([^"]*)"|'([^']*)'|([^\t\n\f\r "'<>]+)))?/y
  const commentEnd = /--!?>/g
  const emitText = (from, to) => {
    const tag = stack.at(-1)
    if (from < to && !tag?.ignored) text(decodeEntities(html.slice(from, to)), tag)
  }
  const pop = implied => {
    const tag = stack.pop()
    if (!tag.ignored) close(tag, implied, stack.at(-1))
  }

  for (let cursor = 0; cursor < html.length;) {
    const start = html.indexOf('<', cursor)
    if (start < 0) { emitText(cursor, html.length); break }
    emitText(cursor, start)
    if (html.startsWith('<!--', start)) {
      commentEnd.lastIndex = start + 4
      cursor = commentEnd.exec(html) ? commentEnd.lastIndex : html.length
      continue
    }
    if (html.startsWith('<![CDATA[', start)) {
      const end = html.indexOf(']]>', start + 9)
      cursor = end < 0 ? html.length : end + 3
      continue
    }
    if (html[start + 1] === '!' || html[start + 1] === '?') {
      cursor = start + 2
      while (cursor < html.length && html[cursor] !== '>') {
        const char = html[cursor++]
        if (char === '"' || char === "'") {
          const end = html.indexOf(char, cursor)
          cursor = end < 0 ? html.length : end + 1
        }
      }
      cursor++
      continue
    }
    tagStart.lastIndex = start
    const head = tagStart.exec(html)
    if (!head) { emitText(start, start + 1); cursor = start + 1; continue }

    const name = head[2].toLowerCase()
    let className, encoded, selfClosing = false
    cursor = tagStart.lastIndex
    for (;;) {
      while (HTML_SPACE.test(html[cursor])) cursor++
      if (html[cursor] === '/' && html[cursor + 1] === '>') { selfClosing = true; cursor += 2; break }
      if (html[cursor] === '>') { cursor++; break }
      attribute.lastIndex = cursor
      const attr = attribute.exec(html)
      if (!attr) fail('malformed HTML tag')
      cursor = attribute.lastIndex
      const key = attr[1].toLowerCase()
      if (key === 'class' && className === undefined) className = decodeEntities(attr[2] ?? attr[3] ?? attr[4] ?? '')
      if (key === 'encoded-content') {
        const quoted = attr[2] ?? attr[3]
        encoded = encoded === undefined && quoted !== undefined ? decodeEntities(quoted) : null
      }
    }
    if (head[1]) {
      const matching = stack.findLastIndex(tag => tag.name === name)
      if (matching >= 0 && (!stack.at(-1).ignored || stack[matching].ignored)) {
        while (stack.length > matching) pop(stack.length - 1 !== matching)
      }
      continue
    }
    if (stack.length >= 128) fail('HTML exceeds the nesting limit')
    const parent = stack.at(-1)
    const foreign = parent?.foreign || name === 'svg' || name === 'math'
    const inRenderer = parent?.inRenderer || parent?.name === 'rt-renderer'
    const tag = { name, foreign, inRenderer, ignored: parent?.ignored || IGNORED_TAGS.has(name) }
    stack.push(tag)
    if (!tag.ignored) open(tag, parent, className, encoded)
    if (VOID_TAGS.has(name) || (foreign && selfClosing)) pop(true)
    else if (RAW_TAGS.has(name)) {
      const end = new RegExp(`</${name}(?=[\\t\\n\\f\\r />])`, 'ig')
      end.lastIndex = cursor
      cursor = end.exec(html)?.index ?? html.length
    }
  }
  while (stack.length) pop(true)
}

const hasClass = (className, name) => className?.split(/[\t\n\f\r ]+/).includes(name)

function findBulletin(html) {
  let title, bulletin
  walkHtml(html, {
    open(tag, parent, className, encoded) {
      if (bulletin && !bulletin.closed) {
        if (!bulletin.content) {
          if (parent !== bulletin.parent || tag.name !== 'div' || !hasClass(className, 'block-widget-content')) {
            fail('expected the content widget adjacent to the retail heading')
          }
          bulletin.content = tag
        } else if (tag.name === 'rt-renderer' || parent === bulletin.content) {
          if (tag.name !== 'rt-renderer' || parent !== bulletin.content || bulletin.renderer || !encoded) {
            fail('expected one rt-renderer with quoted encoded-content in the retail widget')
          }
          bulletin.renderer = tag
          bulletin.encoded = encoded
        }
      } else if (!title && tag.name === 'h3' && !tag.inRenderer && hasClass(className, 'block-widget-title')) {
        title = { tag, text: '' }
      }
    },
    text(value, tag) {
      if (title) title.text += value
      if (bulletin && !bulletin.closed && (!bulletin.content || tag === bulletin.content) && /\S/u.test(value)) {
        fail('unexpected text outside the retail renderer')
      }
    },
    close(tag, implied, parent) {
      if (tag === title?.tag) {
        const date = TITLE.exec(latinDigits(normalizeText(title.text)))
        title = undefined
        if (date) {
          if (implied || bulletin) fail('unclosed or duplicate retail heading')
          bulletin = { date, parent }
        }
      }
      if (!bulletin || bulletin.closed) return
      if (tag === bulletin.parent || (tag === bulletin.renderer && implied)) fail('unclosed retail widget or renderer')
      if (tag === bulletin.content) {
        if (implied || !bulletin.renderer) fail('unclosed retail widget or missing renderer')
        bulletin.closed = true
      }
    },
  })
  if (!bulletin?.closed) fail('missing the Dhaka Metropolitan retail heading and widget')
  return bulletin
}

function decodeWidget(encoded) {
  if (encoded.length > Math.ceil(MAX_WIDGET_BYTES / 3) * 4) fail('encoded widget exceeds the size limit')
  if (encoded.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) fail('invalid Base64 widget')
  const bytes = Buffer.from(encoded, 'base64')
  if (bytes.length > MAX_WIDGET_BYTES) fail('decoded widget exceeds the size limit')
  if (bytes.toString('base64') !== encoded) fail('invalid Base64 widget')
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    fail('widget is not valid UTF-8')
  }
}

function marqueeText(markup) {
  const out = []
  let marquee, closed
  walkHtml(markup, {
    open(tag) {
      if (tag.name === 'marquee') {
        if (marquee) fail('multiple marquees in the retail widget')
        marquee = tag
      }
      if (marquee && !closed && BLOCKS.has(tag.name)) out.push(BLOCK_END)
    },
    text(value) {
      if (!marquee || closed) {
        if (/\S/u.test(value)) fail('unexpected text outside the retail marquee')
        return
      }
      if (/[\u0000-\u0008\u000b\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(value)) fail('unexpected control character in the marquee')
      out.push(value)
    },
    close(tag, implied) {
      if (tag === marquee) {
        if (implied) fail('unclosed retail marquee')
        closed = true
      } else if (marquee && !closed) {
        if (BLOCKS.has(tag.name)) out.push(BLOCK_END)
        else if (tag.name === 'span') out.push(SPAN_END)
      }
    },
  })
  if (!closed) fail('missing the retail marquee')
  return normalizeText(out.join(''))
}

function toPaisa(value) {
  const [whole, fraction = ''] = latinDigits(value).split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

function parseDhakaRetailBulletin(html, now = Date.now()) {
  if (typeof html !== 'string') throw new TypeError('DAM homepage must be UTF-8 HTML text')
  if (html.length > MAX_HTML_BYTES || Buffer.byteLength(html, 'utf8') > MAX_HTML_BYTES) fail('homepage exceeds the 4 MiB UTF-8 limit')
  if (!Number.isFinite(now) || !Number.isFinite(new Date(now).getTime())) fail('invalid clock')

  const { date: [, day, month, year], encoded } = findBulletin(html)
  const observedOn = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
  const midnight = new Date(`${observedOn}T00:00:00Z`)
  if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== observedOn) fail('invalid observation date')
  if (observedOn > dhakaDay(now)) fail('future observation date in Dhaka')

  const prices = new Map()
  const skippedLabels = []
  let rows = 0
  function addRow(text) {
    if (++rows > MAX_ROWS) fail('too many price rows')
    const row = ROW.exec(text.trim())
    if (!row) fail(`malformed price row ${rows}`)
    const [, name, sourceUnit, low, high] = row
    const label = name.trim()
    if (label.length > 100 || !/\p{L}/u.test(label) || /[<>]/u.test(label)) fail(`invalid product label in row ${rows}`)
    const product = BY_LABEL.get(labelKey(label))
    const unit = UNITS.get(latinDigits(sourceUnit).replace(/ /g, ''))
    if (!unit || (product && (product.unit !== unit || (isBuiltInProduct(product.id) && !validUnit(product.id, unit))))) {
      fail(`invalid unit in row ${rows}${product ? ` for ${product.id}` : ''}`)
    }
    const lowPaisa = toPaisa(low), highPaisa = toPaisa(high)
    if (!Number.isSafeInteger(lowPaisa) || !Number.isSafeInteger(highPaisa) || lowPaisa <= 0 || highPaisa > MAX_PRICE_PAISA || lowPaisa > highPaisa) {
      fail(`invalid price range in row ${rows}`)
    }
    if (!product) { skippedLabels.push(label); return }
    if (prices.has(product.id)) fail(`duplicate price for ${product.id}`)
    prices.set(product.id, { id: product.id, unit, lowPaisa, highPaisa })
  }

  // Some official rows omit the pipe. A percentage ends its row; spans are soft boundaries
  // only after a full price range, so inline formatting can still split a single label or price.
  for (const block of marqueeText(decodeWidget(encoded)).split(/[|\x02]/u)) {
    const segments = block.split(CHANGE)
    for (let i = 0; i < segments.length; i++) {
      let pending = ''
      for (const part of segments[i].split(SPAN_END)) {
        if (/^ *\p{L}/u.test(part) && ROW.test(pending.trim())) { addRow(pending); pending = '' }
        pending += part
        if (pending.length > MAX_ROW_LENGTH) fail('price row exceeds the length limit')
      }
      if (pending.trim()) addRow(pending)
      else if (i < segments.length - 1) fail('percentage without a preceding price row')
    }
  }
  if (!rows) fail('missing price rows')

  const observed = CATALOGUE.filter(product => prices.has(product.id))
  const products = observed.filter(({ id }) => !isBuiltInProduct(id))
    .map(({ id, bn, en, unit, categoryId }) => ({ id, bn, en, units: [unit], categoryId }))
  const categories = CATEGORIES.filter(({ id }) => products.some(product => product.categoryId === id)).map(category => ({ ...category }))
  return {
    observedOn, skippedLabels, complete: prices.size === CATALOGUE.length && !skippedLabels.length,
    snapshot: {
      version: 2,
      markets: [{ ...DHAKA_MARKET }],
      retailReports: [{ kind: 'retail', marketId: DHAKA_MARKET.id, observedOn, sourceUrl: DAM_URL, prices: observed.map(({ id }) => prices.get(id)) }],
      categories, products, metals: null,
    },
  }
}

module.exports = { DHAKA_MARKET, DAM_URL, parseDhakaRetailBulletin }
