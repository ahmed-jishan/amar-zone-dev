const { Buffer } = require('node:buffer')
const { URL } = require('node:url')
const { dhakaDay, isBuiltInProduct, MAX_PRICE_PAISA, validUnit } = require('../../src/features/market/catalog')

const RETAIL_CSV_HEADER = 'market_id,market_name_bn,market_name_en,district_bn,district_en,kind,observed_on,observed_at,source_url,product_id,unit,low_bdt,high_bdt'
const COLUMNS = RETAIL_CSV_HEADER.split(',')
// Match the client feed's market, report and field limits in feed.ts; bound the raw CSV as well.
const MAX_CSV_BYTES = 1024 * 1024
const MAX_MARKETS = 32
const MAX_REPORTS = 256
const MAX_URL_LENGTH = 1024

function rowError(row, message) {
  throw new Error(`CSV row ${row}: ${message}`)
}

function* readRows(text) {
  let cursor = text.charCodeAt(0) === 0xfeff ? 1 : 0
  for (let row = 1; cursor < text.length; row++) {
    const fields = []
    for (;;) {
      const column = COLUMNS[fields.length]
      if (!column) rowError(row, `expected ${COLUMNS.length} fields, found extra fields`)
      if (text[cursor] === '"') {
        const start = ++cursor
        for (;;) {
          cursor = text.indexOf('"', cursor)
          if (cursor === -1) rowError(row, `unterminated quoted field (${column})`)
          if (text[cursor + 1] !== '"') break
          cursor += 2
        }
        fields.push(text.slice(start, cursor).replace(/""/g, '"'))
        cursor++
      } else {
        const start = cursor
        while (cursor < text.length && text[cursor] !== ',' && text[cursor] !== '\r' && text[cursor] !== '\n') {
          if (text[cursor] === '"') rowError(row, `unexpected quote in ${column}; quote the entire field`)
          cursor++
        }
        fields.push(text.slice(start, cursor))
      }

      const next = text[cursor]
      if (next === ',') {
        cursor++
        continue
      }
      if (next === '\r') {
        if (text[cursor + 1] !== '\n') rowError(row, 'expected LF after CR')
        cursor += 2
      } else if (next === '\n') cursor++
      else if (next !== undefined) rowError(row, `unexpected character after closing quote in ${column}`)

      if (fields.length !== COLUMNS.length) rowError(row, `expected ${COLUMNS.length} fields, found ${fields.length}`)
      yield fields
      break
    }
  }
}

function utcInstant(value) {
  if (!/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) return null
  const date = new Date(value)
  const canonical = value.length === 20 ? `${value.slice(0, -1)}.000Z` : value
  return Number.isFinite(date.getTime()) && date.toISOString() === canonical ? date.getTime() : null
}

function validSourceUrl(value) {
  if (value.length > MAX_URL_LENGTH || /[\s\\\u0000-\u001f\u007f]/.test(value) || !/^https:\/\/[^@/?#]+(?:[/?#]|$)/i.test(value)) return false
  try { return new URL(value).href.length <= MAX_URL_LENGTH } catch { return false }
}

function bdtToPaisa(value, row, column) {
  const digits = value.replace(/[\u09e6-\u09ef]/g, digit => String(digit.charCodeAt(0) - 0x09e6))
  const parts = /^([0-9]+)(?:\.([0-9]{1,2}))?$/.exec(digits)
  if (!parts) rowError(row, `${column} must be a BDT decimal with at most two places, without currency signs or grouping`)
  const paisa = Number(parts[1]) * 100 + Number((parts[2] ?? '').padEnd(2, '0'))
  if (!Number.isSafeInteger(paisa) || paisa <= 0 || paisa > MAX_PRICE_PAISA) {
    rowError(row, `${column} must be greater than zero and at most ${MAX_PRICE_PAISA / 100} BDT`)
  }
  return paisa
}

function parseRetailCsv(text) {
  if (typeof text !== 'string') throw new TypeError('Retail CSV must be UTF-8 text')
  if (text.length > MAX_CSV_BYTES || Buffer.byteLength(text, 'utf8') > MAX_CSV_BYTES) throw new Error('Retail CSV exceeds the 1 MiB UTF-8 limit')

  const rows = readRows(text)
  const header = rows.next().value
  if (!header || !header.every((value, i) => value === COLUMNS[i])) rowError(1, `expected header: ${RETAIL_CSV_HEADER}`)

  const markets = new Map()
  const reports = new Map()
  let row = 1
  for (const fields of rows) {
    row++
    const [marketId, nameBn, nameEn, districtBn, districtEn, kind, observedOn, observedAt, sourceUrl, id, unit, lowBdt, highBdt] = fields
    if (marketId.length > 64 || marketId === 'constructor' || marketId === 'prototype' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(marketId)) {
      rowError(row, 'market_id must be a lowercase slug of up to 64 characters')
    }
    for (let i = 1; i <= 4; i++) {
      if (fields[i].length > 100 || !fields[i].trim() || /[\u0000-\u001f\u007f]/.test(fields[i])) {
        rowError(row, `${COLUMNS[i]} must be a nonempty label of up to 100 characters without control characters`)
      }
    }
    if (kind !== 'retail') rowError(row, 'kind must be retail')
    if (utcInstant(`${observedOn}T00:00:00Z`) === null) rowError(row, 'observed_on must be a Bangladesh calendar day (YYYY-MM-DD, years 2000-2099)')
    const instant = observedAt === '' ? null : utcInstant(observedAt)
    if (observedAt !== '' && (instant === null || dhakaDay(instant) !== observedOn)) {
      rowError(row, 'observed_at must be blank or an exact UTC ISO instant ending in Z on the stated Bangladesh day')
    }
    if (!validSourceUrl(sourceUrl)) rowError(row, 'source_url must be an absolute HTTPS URL without credentials, up to 1024 characters')
    if (!isBuiltInProduct(id)) rowError(row, 'product_id must be a built-in market product ID')
    if (!validUnit(id, unit)) rowError(row, `unit is not allowed for ${id}`)
    const lowPaisa = bdtToPaisa(lowBdt, row, 'low_bdt')
    const highPaisa = bdtToPaisa(highBdt, row, 'high_bdt')
    if (lowPaisa > highPaisa) rowError(row, 'low_bdt must not exceed high_bdt')

    const market = markets.get(marketId)
    if (!market) {
      if (markets.size === MAX_MARKETS) rowError(row, `at most ${MAX_MARKETS} markets are allowed`)
      markets.set(marketId, { id: marketId, nameBn, nameEn, districtBn, districtEn })
    } else if (market.nameBn !== nameBn || market.nameEn !== nameEn || market.districtBn !== districtBn || market.districtEn !== districtEn) {
      rowError(row, `conflicting market labels for ${marketId}`)
    }

    // Match the client's instant-based key while retaining the operator's raw fields for validation.
    const key = `${marketId}:${observedOn}:${instant ?? ''}`
    let report = reports.get(key)
    if (!report) {
      if (reports.size === MAX_REPORTS) rowError(row, `at most ${MAX_REPORTS} retail observations are allowed`)
      report = { kind, marketId, observedOn, ...(observedAt ? { observedAt } : {}), sourceUrl, prices: [] }
      reports.set(key, report)
    } else if (report.sourceUrl !== sourceUrl) rowError(row, 'conflicting source_url for this observation')
    if (report.prices.some(price => price.id === id)) rowError(row, `duplicate product_id ${id} for this observation`)
    report.prices.push({ id, unit, lowPaisa, highPaisa })
  }

  if (!reports.size) rowError(2, 'expected at least one retail price row')
  return { version: 2, markets: [...markets.values()], retailReports: [...reports.values()], categories: [], products: [], metals: null }
}

module.exports = { RETAIL_CSV_HEADER, parseRetailCsv }
