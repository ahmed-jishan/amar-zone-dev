const { createHash } = require('node:crypto')
const { createServer } = require('node:http')

const BOOTSTRAP_JSON = JSON.stringify({ version: 1, publishedAt: null, markets: [], retailReports: [], metals: null })
const BOOTSTRAP = { json: BOOTSTRAP_JSON, etag: `"${createHash('sha256').update(BOOTSTRAP_JSON).digest('hex')}"` }
const ENTITY_TAG = /^(?:W\/)?"[\x21\x23-\x7e\x80-\xff]*"$/
const PUBLIC_CACHE = 'public, max-age=60, must-revalidate'

function matchesIfNoneMatch(value, etag) {
  if (value === undefined) return false
  if (/^[ \t]*\*[ \t]*$/.test(value)) return true
  const opaqueTag = etag.replace(/^W\//, '')
  // A quoted opaque tag may contain a comma. Only compare a well-formed list.
  const item = /[ \t]*(?:(?:W\/)?("[\x21\x23-\x7e\x80-\xff]*")[ \t]*)?(?:,|$)/y
  let matched = false
  while (item.lastIndex < value.length) {
    const next = item.exec(value)
    if (!next) return false
    if (next[1] === opaqueTag) matched = true
  }
  return matched
}

function sendJson(request, response, status, json) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Content-Length', Buffer.byteLength(json))
  response.end(request.method === 'HEAD' ? undefined : json)
}

function createMarketHttpServer({ readCurrent }) {
  if (typeof readCurrent !== 'function') throw new TypeError('readCurrent must be a function')

  function handleRequest(request, response) {
    const { headers, method, url } = request
    const isFeed = url === '/market-prices.json'
    const hasBody = headers['transfer-encoding'] !== undefined || Number(headers['content-length']) > 0
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    if (hasBody) response.setHeader('Connection', 'close')

    if (!isFeed && url !== '/healthz') return sendJson(request, response, 404, '{"error":"Not found"}')
    if (isFeed) {
      response.setHeader('Access-Control-Allow-Origin', '*')
      response.setHeader('Access-Control-Expose-Headers', 'ETag')
    }

    const allow = isFeed ? 'GET, HEAD, OPTIONS' : 'GET, HEAD'
    if (method !== 'GET' && method !== 'HEAD' && !(isFeed && method === 'OPTIONS')) {
      response.setHeader('Allow', allow)
      return sendJson(request, response, 405, '{"error":"Method not allowed"}')
    }
    if (hasBody) return sendJson(request, response, 400, '{"error":"Request bodies are not accepted"}')
    if (method === 'OPTIONS') {
      response.statusCode = 204
      response.setHeader('Allow', allow)
      response.setHeader('Access-Control-Allow-Methods', allow)
      response.setHeader('Access-Control-Allow-Headers', 'If-None-Match')
      return response.end()
    }

    let json, etag
    try {
      const current = readCurrent()
      const release = current === null ? BOOTSTRAP : current
      json = release.json
      etag = release.etag
      if (typeof json !== 'string' || !json || typeof etag !== 'string' || !ENTITY_TAG.test(etag)) {
        throw new TypeError('Invalid approved release')
      }
    } catch {
      return sendJson(request, response, 503, '{"error":"Service unavailable"}')
    }

    if (!isFeed) return sendJson(request, response, 200, '{"status":"ok"}')
    response.setHeader('Cache-Control', PUBLIC_CACHE)
    response.setHeader('ETag', etag)
    if (matchesIfNoneMatch(headers['if-none-match'], etag)) {
      response.statusCode = 304
      return response.end()
    }
    return sendJson(request, response, 200, json)
  }

  const server = createServer({
    headersTimeout: 5_000,
    requestTimeout: 10_000,
    keepAliveTimeout: 5_000,
    connectionsCheckingInterval: 1_000,
    maxHeaderSize: 8 * 1024,
  }, handleRequest)
  // Reject body-bearing requests without inviting a client to send the body.
  server.on('checkContinue', handleRequest)
  server.setTimeout(10_000)
  return server
}

module.exports = { createMarketHttpServer }
