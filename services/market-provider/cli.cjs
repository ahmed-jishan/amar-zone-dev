const fs = require('node:fs')
const path = require('node:path')
const { MAX_FEED_SIZE } = require('../../src/features/market/feed')
const { initializeProvider, openProvider, permissionReference } = require('./store.cjs')
const { RETAIL_CSV_HEADER, parseRetailCsv } = require('./retail-input.cjs')
const { createMarketHttpServer } = require('./http.cjs')
const { fetchDhakaBulletin, dhakaResult, syncDhaka } = require('./dhaka-sync.cjs')

const HELP = `Market Provider (private operator CLI)

  init --origin https://prices.example.com   Bind a new SQLite database to a publisher.
  template                                  Print the retail CSV header.
  stage FILE --rights-ref REF                Stage authorized CSV or a full version 2 JSON snapshot.
  review DRAFT_ID                            See exact proposed changes and a review token.
  publish DRAFT_ID REVIEW_TOKEN              Publish the reviewed draft atomically.
  status                                    Show the installed endpoint and current revision.
  serve                                     Start the read-only feed at 127.0.0.1.
  dhaka-preview                             Read the official Dhaka retail bulletin without writing.
  dhaka-sync --rights-ref REF [--publish]    Collect today's bulletin as a draft; guarded automatic release is opt-in.

MARKET_PROVIDER_DB defaults to market-data/prices.sqlite.
MARKET_PROVIDER_PORT defaults to 3131.
The public service never accepts uploads or writes. Put it behind your HTTPS proxy for remote access.
`

const print = value => console.log(JSON.stringify(value, null, 2))

function readInput(filename) {
  const fd = fs.openSync(filename, 'r')
  try {
    const stat = fs.fstatSync(fd)
    const { size, mtimeMs, ctimeMs } = stat
    if (!stat.isFile() || size <= 0 || size > MAX_FEED_SIZE) throw new Error('Use a nonempty CSV or JSON file no larger than 1 MiB.')
    const bytes = Buffer.alloc(size + 1)
    let position = 0
    while (position < bytes.length) {
      const read = fs.readSync(fd, bytes, position, bytes.length - position, position)
      if (!read) break
      position += read
    }
    const after = fs.fstatSync(fd)
    if (position !== size || after.size !== size || after.mtimeMs !== mtimeMs || after.ctimeMs !== ctimeMs) throw new Error('The input file changed while it was being read. Try again.')
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size))
  } finally { fs.closeSync(fd) }
}

function draftId(value) {
  if (!/^[1-9]\d*$/.test(value)) throw new Error('Enter a valid draft ID.')
  return Number(value)
}

function serve(filename) {
  const rawPort = process.env.MARKET_PROVIDER_PORT || '3131'
  const port = Number(rawPort)
  if (!/^\d+$/.test(rawPort) || !Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error('MARKET_PROVIDER_PORT must be a port between 1 and 65535.')
  const provider = openProvider(filename, { readOnly: true })
  const server = createMarketHttpServer({ readCurrent: provider.readCurrent })
  const shutdown = () => server.close()
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
  server.once('close', () => {
    process.removeListener('SIGINT', shutdown)
    process.removeListener('SIGTERM', shutdown)
    provider.close()
  })
  server.once('error', error => {
    console.error(`Market feed could not start: ${error.message}`)
    process.exitCode = 1
    server.close()
  })
  server.listen(port, '127.0.0.1', () => {
    console.log(`Market feed listening at http://127.0.0.1:${port}/market-prices.json`)
    console.log(`Configured public URL: ${provider.endpoint}`)
  })
}

async function main(args) {
  const [command, ...rest] = args
  if (!command || command === '--help' || command === 'help') { console.log(HELP); return }
  const filename = path.resolve(process.env.MARKET_PROVIDER_DB || 'market-data/prices.sqlite')
  if (command === 'init' && rest.length === 2 && rest[0] === '--origin') { print({ endpoint: initializeProvider(filename, rest[1]) }); return }
  if (command === 'template' && !rest.length) { console.log(Array.isArray(RETAIL_CSV_HEADER) ? RETAIL_CSV_HEADER.join(',') : RETAIL_CSV_HEADER); return }
  if (command === 'serve' && !rest.length) { serve(filename); return }
  if (command === 'dhaka-preview' && !rest.length) {
    const bulletin = await fetchDhakaBulletin()
    const info = dhakaResult(bulletin)
    print({ ...info, state: info.observedOn === info.today ? 'available' : 'stale', snapshot: bulletin.snapshot })
    return
  }
  if (command === 'dhaka-sync' && (rest.length === 2 || (rest.length === 3 && rest[2] === '--publish')) && rest[0] === '--rights-ref') {
    const rightsRef = permissionReference(rest[1])
    const bulletin = await fetchDhakaBulletin()
    const info = dhakaResult(bulletin)
    if (info.observedOn !== info.today) {
      print({ ...info, state: 'stale', message: 'The source has not provided a bulletin for today. The published feed was not changed.' })
      return
    }
    const provider = openProvider(filename)
    try { print(syncDhaka(provider, bulletin, { rightsRef, autoPublish: rest[2] === '--publish' })) } finally { provider.close() }
    return
  }
  if (command === 'stage' && rest.length === 3 && rest[1] === '--rights-ref') {
    const type = path.extname(rest[0]).toLowerCase()
    if (type !== '.csv' && type !== '.json') throw new Error('Use a UTF-8 retail CSV or full version 2 JSON snapshot. PDF is not imported directly.')
    const text = readInput(rest[0])
    const input = type === '.csv' ? parseRetailCsv(text) : JSON.parse(text)
    const provider = openProvider(filename)
    try { print(provider.stage(input, type === '.csv' ? 'csv' : 'snapshot', rest[2])) } finally { provider.close() }
    return
  }
  if ((command === 'review' && rest.length === 1) || (command === 'publish' && rest.length === 2) || (command === 'status' && !rest.length)) {
    const provider = openProvider(filename)
    try {
      if (command === 'review') print(provider.review(draftId(rest[0])))
      if (command === 'publish') print(provider.publish(draftId(rest[0]), rest[1]))
      if (command === 'status') print(provider.status())
    } finally { provider.close() }
    return
  }
  throw new Error(`Unknown or incomplete command. Run --help for usage.`)
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
