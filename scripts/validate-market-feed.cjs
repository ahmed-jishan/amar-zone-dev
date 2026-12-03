const fs = require('node:fs')
const { loadEnvConfig } = require('@next/env')
const { validateMarketFeed } = require('../src/features/market/feed.ts')
const { marketEndpoint, MAX_FEED_SIZE } = require('../src/features/market/storage.ts')

const flags = process.argv.slice(2)
const filename = flags.find(value => value !== '--require-rates') || 'public/market-prices.json'
try {
  loadEnvConfig(process.cwd())
  const endpoint = marketEndpoint()
  if (!endpoint) throw new Error('NEXT_PUBLIC_MARKET_FEED_URL must be a direct public HTTPS URL.')
  if (fs.statSync(filename).size > MAX_FEED_SIZE) throw new Error(`Snapshot exceeds the ${MAX_FEED_SIZE / 1024} KiB limit.`)
  const feed = validateMarketFeed(JSON.parse(fs.readFileSync(filename, 'utf8')), Date.now(), endpoint)
  if (!feed) throw new Error('Snapshot does not match the market schema. Check dates, catalogue, provenance, units and prices.')
  const retail = feed.retailReports.reduce((size, report) => size + report.prices.length, 0)
  const metals = feed.metals?.prices.length ?? 0
  if (flags.includes('--require-rates') && !retail && !metals) throw new Error('No publishable price rows were supplied.')
  console.log(`Market snapshot schema OK: ${retail} retail rows, ${metals} metal rows. Source reuse and accuracy require human review.`)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
