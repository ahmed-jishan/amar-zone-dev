const assert = require('node:assert/strict')
const { once } = require('node:events')
const http = require('node:http')
const test = require('node:test')
const { createMarketHttpServer } = require('../services/market-provider/http.cjs')

const FEED_PATH = '/market-prices.json'
const EMPTY = { version: 1, publishedAt: null, markets: [], retailReports: [], metals: null }
const APPROVED = {
  etag: '"approved,one"',
  json: `${JSON.stringify({
    ...EMPTY,
    publishedAt: '2026-12-01T06:00:00Z',
    markets: [{ id: 'test-market', nameBn: '\u09a2\u09be\u0995\u09be', nameEn: 'Test market', districtBn: '\u09a2\u09be\u0995\u09be', districtEn: 'Test district' }],
    retailReports: [{
      kind: 'retail', marketId: 'test-market', observedOn: '2026-12-01',
      sourceUrl: 'https://market.dam.gov.bd/market_daily_price_report/print',
      prices: [{ id: 'farm-eggs-red', unit: 'four', lowPaisa: 5_000, highPaisa: 5_400 }],
    }],
  }, null, 2)}\n`,
}

async function serve(t, readCurrent) {
  const server = createMarketHttpServer({ readCurrent })
  assert.ok(server instanceof http.Server)
  assert.equal(server.listening, false)
  const listening = once(server, 'listening')
  server.listen(0, '127.0.0.1')
  await listening
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())))
  const { port } = server.address()

  return ({ path = FEED_PATH, method = 'GET', headers, body } = {}) => new Promise((resolve, reject) => {
    let continued = false
    const request = http.request({
      host: '127.0.0.1', port, path, method, agent: false,
      headers: body === undefined ? headers : { 'Content-Length': Buffer.byteLength(body), ...headers },
    }, response => {
      const chunks = []
      response.on('data', chunk => chunks.push(chunk))
      response.on('error', reject)
      response.on('end', () => resolve({
        status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks), continued,
      }))
    })
    request.on('continue', () => { continued = true })
    request.on('error', reject)
    request.setTimeout(3_000, () => request.destroy(new Error('Loopback request timed out')))
    request.end(body)
  })
}

test('serves the undated v1 bootstrap and reports readiness without a publication', async t => {
  const request = await serve(t, () => null)
  const feed = await request({ headers: { Origin: 'https://localhost' } })
  assert.equal(feed.status, 200)
  assert.deepEqual(JSON.parse(feed.body.toString('utf8')), EMPTY)
  assert.equal(feed.headers['content-type'], 'application/json; charset=utf-8')
  assert.equal(feed.headers['x-content-type-options'], 'nosniff')
  assert.equal(feed.headers['access-control-allow-origin'], '*')
  assert.equal(feed.headers['access-control-expose-headers'], 'ETag')
  assert.equal(feed.headers['access-control-allow-credentials'], undefined)
  assert.equal(feed.headers['set-cookie'], undefined)
  assert.equal(feed.headers['cache-control'], 'public, max-age=60, must-revalidate')
  assert.match(feed.headers.etag, /^"[a-f0-9]{64}"$/)
  const cached = await request({ headers: { 'If-None-Match': feed.headers.etag } })
  assert.equal(cached.status, 304)
  assert.equal(cached.body.length, 0)

  const health = await request({ path: '/healthz' })
  assert.equal(health.status, 200)
  assert.deepEqual(JSON.parse(health.body.toString('utf8')), { status: 'ok' })
  assert.equal(health.headers['cache-control'], 'no-store')
  assert.equal(health.headers.etag, undefined)
  assert.equal(health.headers['access-control-allow-origin'], undefined)
  const head = await request({ path: '/healthz', method: 'HEAD' })
  assert.equal(head.status, 200)
  assert.equal(head.headers['content-length'], health.headers['content-length'])
  assert.equal(head.body.length, 0)
})

test('delivers the exact approved UTF-8 bytes and only revalidates the current release', async t => {
  let current = APPROVED
  const request = await serve(t, () => current)
  const feed = await request()
  assert.equal(feed.status, 200)
  assert.deepEqual(feed.body, Buffer.from(APPROVED.json, 'utf8'))
  assert.equal(feed.headers.etag, APPROVED.etag)
  assert.equal(Number(feed.headers['content-length']), feed.body.length)

  const head = await request({ method: 'HEAD', headers: { 'If-None-Match': '"something-else"' } })
  assert.equal(head.status, 200)
  for (const name of ['content-type', 'content-length', 'etag', 'cache-control']) {
    assert.equal(head.headers[name], feed.headers[name])
  }
  assert.equal(head.body.length, 0)

  for (const [method, value] of [
    ['GET', APPROVED.etag],
    ['HEAD', ['"other"', `W/${APPROVED.etag}`]],
    ['GET', '*'],
    ['HEAD', `, "other", ${APPROVED.etag}, `],
  ]) {
    const cached = await request({ method, headers: { 'If-None-Match': value } })
    assert.equal(cached.status, 304, String(value))
    assert.equal(cached.body.length, 0)
    assert.equal(cached.headers['content-length'], undefined)
    assert.equal(cached.headers.etag, APPROVED.etag)
    assert.equal(cached.headers['cache-control'], feed.headers['cache-control'])
    assert.equal(cached.headers['access-control-allow-origin'], '*')
  }
  for (const value of [`${APPROVED.etag}, invalid`, `*, ${APPROVED.etag}`, 'w/"approved,one"', '"approved,ONE"']) {
    const notMatched = await request({ headers: { 'If-None-Match': value } })
    assert.equal(notMatched.status, 200, value)
    assert.deepEqual(notMatched.body, feed.body)
  }

  current = { json: JSON.stringify({ ...EMPTY, publishedAt: '2026-12-02T06:00:00Z' }), etag: '"approved-two"' }
  const withdrawal = await request({ headers: { 'If-None-Match': APPROVED.etag } })
  assert.equal(withdrawal.status, 200)
  assert.equal(withdrawal.headers.etag, current.etag)
  assert.deepEqual(withdrawal.body, Buffer.from(current.json, 'utf8'))
})

test('permits only exact read routes and a bodyless feed preflight without reading drafts', async t => {
  let reads = 0
  const request = await serve(t, () => { reads++; return APPROVED })
  const preflight = await request({ method: 'OPTIONS', headers: {
    Origin: 'https://example.test', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'If-None-Match',
  } })
  assert.equal(preflight.status, 204)
  assert.equal(preflight.body.length, 0)
  assert.equal(preflight.headers['content-length'], undefined)
  assert.equal(preflight.headers['access-control-allow-origin'], '*')
  assert.equal(preflight.headers['access-control-allow-methods'], 'GET, HEAD, OPTIONS')
  assert.equal(preflight.headers['access-control-allow-headers'], 'If-None-Match')
  assert.equal(preflight.headers['cache-control'], 'no-store')

  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const denied = await request({ method, headers: { Expect: '100-continue' }, body: '{"draft":true}' })
    assert.equal(denied.status, 405)
    assert.equal(denied.continued, false)
    assert.equal(denied.headers.allow, 'GET, HEAD, OPTIONS')
    assert.equal(denied.headers['cache-control'], 'no-store')
    assert.equal(denied.headers.etag, undefined)
  }
  const healthOptions = await request({ path: '/healthz', method: 'OPTIONS' })
  assert.equal(healthOptions.status, 405)
  assert.equal(healthOptions.headers.allow, 'GET, HEAD')
  const body = await request({ body: 'not accepted' })
  assert.equal(body.status, 400)
  assert.equal(body.headers['cache-control'], 'no-store')

  for (const path of ['/admin', '/drafts', '/publish', `${FEED_PATH}/`, `${FEED_PATH}?draft=1`, '/%6darket-prices.json', '/healthz?details=1']) {
    const missing = await request({ path, headers: { 'If-None-Match': '*' } })
    assert.equal(missing.status, 404, path)
    assert.equal(missing.headers['cache-control'], 'no-store')
    assert.equal(missing.headers['access-control-allow-origin'], undefined)
    assert.deepEqual(JSON.parse(missing.body.toString('utf8')), { error: 'Not found' })
  }
  assert.equal(reads, 0)
})

test('returns only a generic no-store 503 for failed reads, even with a still-matching validator', async t => {
  let available = true
  const privateDetail = 'SQLITE_CORRUPT: C:\\private\\drafts.sqlite review-token'
  const request = await serve(t, () => {
    if (!available) throw new Error(privateDetail)
    return APPROVED
  })
  const { headers } = await request()
  assert.equal(headers.etag, APPROVED.etag)
  available = false
  for (const path of [FEED_PATH, '/healthz']) {
    for (const method of ['GET', 'HEAD']) {
      const failed = await request({ path, method, headers: { 'If-None-Match': headers.etag } })
      assert.equal(failed.status, 503)
      assert.equal(failed.headers['cache-control'], 'no-store')
      assert.equal(failed.headers['x-content-type-options'], 'nosniff')
      assert.equal(failed.headers['access-control-allow-origin'], path === FEED_PATH ? '*' : undefined)
      assert.equal(failed.headers.etag, undefined)
      assert.equal(failed.headers['set-cookie'], undefined)
      assert.equal(failed.headers['access-control-allow-credentials'], undefined)
      assert.ok(!Object.values(failed.headers).join(' ').includes(privateDetail))
      if (method === 'HEAD') assert.equal(failed.body.length, 0)
      else assert.deepEqual(JSON.parse(failed.body.toString('utf8')), { error: 'Service unavailable' })
    }
  }
})
