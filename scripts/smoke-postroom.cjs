'use strict'

// Run against npm run build's out/, never against a deployed site or a real account.
// For connected CI, set NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID at BUILD time to the public
// web.clientId in android/gmail-registration.json and run this script --require-connected.
// An intentionally unconfigured export runs the offline entry/layout checks instead.
// Optional --screenshots writes synthetic mailbox images to ignored Android build reports.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { chromium } = require('playwright-core')

const root = path.resolve(__dirname, '../out')
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.txt': 'text/plain', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml' }
const scope = 'https://www.googleapis.com/auth/gmail.modify'
const fullScope = 'https://mail.google.com/'
const gis = 'https://accounts.google.com/gsi/client'
const identity = 'https://www.googleapis.com/oauth2/v3/userinfo'
const gmail = 'https://gmail.googleapis.com/gmail/v1/users/me/'
const lateSubject = 'Aster late-only letter'
const draftSubject = 'Aster unsent correspondence'
const draftBody = 'Private draft from the Aster desk.'
const sentSubject = 'Birch approved dispatch'
const sentBody = 'One explicit send from the Birch desk.'
const recipient = 'recipient@example.test'
const jobMetadata = 'id,threadId,internalDate,labelIds,snippet,payload(headers(name,value))'
const jobHistory = 'history(id,messages(id),messagesAdded(message(id)),messagesDeleted(message(id)),labelsAdded(message(id)),labelsRemoved(message(id))),nextPageToken,historyId'
const replyMetadata = 'id,messages(id,threadId,internalDate,labelIds,payload(headers(name,value)))'
const replyHeaders = ['From', 'Subject', 'Auto-Submitted', 'X-Autoreply', 'X-Autorespond', 'Precedence', 'Content-Type', 'Return-Path']

async function serveExport() {
  assert.ok(fs.existsSync(path.join(root, 'mail/index.html')), 'Missing out/mail/index.html; run npm run build first')
  const server = http.createServer((req, res) => {
    try {
      const origin = `http://127.0.0.1:${server.address().port}`
      const url = new URL(req.url, origin)
      if (url.origin !== origin || req.headers.host !== new URL(origin).host || !['GET', 'HEAD'].includes(req.method)) return res.writeHead(403).end()
      const name = decodeURIComponent(url.pathname)
      let file = path.resolve(root, `.${name}`)
      if (file !== root && !file.startsWith(root + path.sep)) return res.writeHead(404).end()
      if (fs.statSync(file).isDirectory()) {
        if (!name.endsWith('/')) return res.writeHead(308, { Location: url.pathname + '/' + url.search }).end()
        file = path.join(file, 'index.html')
      }
      res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' })
      if (req.method === 'HEAD') return res.end()
      fs.createReadStream(file).on('error', () => res.destroy()).pipe(res)
    } catch { res.writeHead(404).end() }
  })
  // This listener is also Chromium's deny proxy for requests that bypass routing. Never forward.
  server.on('connect', (_req, socket) => socket.destroy())
  server.on('upgrade', (_req, socket) => socket.destroy())
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  return server
}

function mailbox(name) {
  const email = `${name.toLowerCase()}@example.test`
  const messages = new Map(), history = []
  let cursor = name === 'Aster' ? 90071992547410000n : 90071992547420000n
  const labels = new Map(['INBOX', 'SENT', 'DRAFT', 'SPAM', 'TRASH', 'STARRED', 'IMPORTANT', 'UNREAD'].map(id => [id, { id, name: id, type: 'system' }]))
  labels.set('Label_keep', { id: 'Label_keep', name: 'Keep', type: 'user' })
  labels.set('Label_proofs', { id: 'Label_proofs', name: 'Proofs', type: 'user' })
  const subject = name === 'Aster' ? 'Saturday at the reading room' : 'The winter issue is ready for review'
  const body = name === 'Aster' ? 'The reading circle will meet by the reference desk at four. Bring the edition with the blue cover.' : 'The corrected proof is ready. Please check the final paragraph before Thursday.'
  function record(row, ...events) {
    row.history = String(++cursor)
    history.push({ id: row.history, ...Object.fromEntries(events.map(event => [event, [{ message: { id: row.id } }]])) })
  }
  function add(id, title, labels, content = `${name} fixture text.`, type = 'text/plain', extra = {}) {
    const row = { id, threadId: `thread-${id}`, title, labels, content, type, from: 'Correspondent <writer@example.test>', to: email, ...extra }
    messages.set(id, row)
    record(row, 'messagesAdded')
    return row
  }
  // IDs are intentionally reused between accounts. A message ID is not a cache key by itself.
  const first = add('shared-letter', subject, ['INBOX'], name === 'Aster' ? body : '', 'multipart/alternative')
  first.html = `<p>${name === 'Aster' ? 'HTML-only alternative' : body}</p><img src="https://postroom-pixel.invalid/read.png" alt="">`
  first.from = 'Eastbank Library <library@example.test>'; first.preview = body.split('. ')[0] + '.'
  const selected = add('selected-letter', name === 'Aster' ? 'Your paper samples are ready' : 'Reference swatches from last month', ['INBOX', 'Label_keep'])
  selected.from = 'Letterpress Studio <studio@example.test>'; selected.preview = 'The three uncoated stocks are at the studio. Collection is available until Friday.'
  add('archived-letter', `${name} archived proof notes`, ['UNREAD', 'Label_proofs'])
  add('spam-letter', `${name} spam sample`, ['SPAM', 'Label_keep'])
  add('untouched-spam', `${name} starred spam`, ['SPAM', 'STARRED'])
  add('untouched-trash', `${name} discarded circular`, ['TRASH', 'Label_keep'])
  const subjects = ['Reading circle on Saturday', 'Proofs for the next issue', 'মাসিক পাঠচক্রের আমন্ত্রণ', 'Your workshop receipt', 'Updated meeting notes',
    'New shelf measurements', 'Guest list for the book fair', 'Could you check the closing time?', 'Printing estimate', `Reference: ${'AB12345'.repeat(14)}`]
  subjects.forEach((title, i) => {
    const row = add(`filing-${i}`, title, i % 2 ? ['INBOX'] : ['INBOX', 'UNREAD'])
    row.from = i % 2 ? 'Print Office <print@example.test>' : 'Reading Room <books@example.test>'
    row.preview = ['We have a seat for you at the next discussion.', 'Here are the marked pages for the next edition.', 'শুক্রবার বিকেলের আলোচনায় আপনাকে আমন্ত্রণ।', 'Thank you for joining the workshop. The reference is below.'][i % 4]
  })
  if (name === 'Aster') add('late-a', lateSubject, ['INBOX'])
  return { email, name, subject, body, messages, labels, add, record, history, get historyId() { return String(cursor) }, drafts: new Map() }
}

function messageData(row, format, requestedHeaders = []) {
  const result = { id: row.id, threadId: row.threadId, historyId: row.history, labelIds: [...row.labels], internalDate: String(row.date ?? 1795770000000), snippet: row.preview || row.title }
  if (format === 'minimal') return result
  let headers = Object.entries({ From: row.from, To: row.to, Subject: row.title, Date: row.date ? new Date(row.date).toUTCString() : 'Thu, 28 May 2026 20:26:40 +0000', 'Message-ID': `<${row.id}@example.test>`, 'Content-Type': `${row.type}; charset=utf-8`, ...row.headers }).map(([name, value]) => ({ name, value }))
  if (format === 'metadata' && requestedHeaders.length) headers = headers.filter(h => requestedHeaders.some(n => n.toLowerCase() === h.name.toLowerCase()))
  result.payload = { mimeType: row.type, partId: '', filename: '', headers }
  if (format === 'full') {
    const encoded = text => ({ size: Buffer.byteLength(text), data: Buffer.from(text).toString('base64url') })
    if (row.type === 'multipart/alternative') {
      result.payload.body = { size: 0 }
      result.payload.parts = [
        { partId: '0', filename: '', mimeType: 'text/plain', headers: [], body: encoded(row.content) },
        { partId: '1', filename: '', mimeType: 'text/html', headers: [], body: encoded(row.html) },
      ]
    } else result.payload.body = encoded(row.content)
  }
  return result
}

function outgoing(raw) {
  assert.equal(typeof raw, 'string', 'A draft/send must carry the composer MIME')
  const text = Buffer.from(raw, 'base64url').toString('utf8').replace(/\r\n/g, '\n')
  const split = text.indexOf('\n\n')
  assert.ok(split > 0, 'Missing MIME header/body boundary')
  const headers = new Map(text.slice(0, split).replace(/\n[ \t]+/g, ' ').split('\n').map(line => {
    const colon = line.indexOf(':')
    return [line.slice(0, colon).toLowerCase(), line.slice(colon + 1).trim()]
  }))
  const title = headers.get('subject')?.replace(/=\?utf-8\?B\?([^?]+)\?=/gi, (_, b64) => Buffer.from(b64, 'base64').toString('utf8'))
  const body = text.slice(split + 2)
  return { title, from: headers.get('from'), to: headers.get('to'), body: (/^base64$/i.test(headers.get('content-transfer-encoding')) ? Buffer.from(body, 'base64').toString('utf8') : body).trimEnd() }
}

function fixture() {
  const boxes = { a: mailbox('Aster'), b: mailbox('Birch') }
  const f = { boxes, grants: [], tokens: new Map(), reads: [], writes: [], errors: [], nextGrant: null, fullGrant: false, permission: null, scanOwner: null, replyScanOwner: null, gisLoads: 0 }
  f.grant = config => {
    try {
      assert.deepEqual(config.scope.split(/\s+/).sort(), ['openid', 'email', f.fullGrant ? fullScope : scope].sort(), 'Only separate Gmail + identity scopes may be requested')
      assert.equal(config.include_granted_scopes, false)
      assert.match(config.prompt, /select_account/)
      const owner = f.nextGrant
      assert.ok(owner && boxes[owner], 'No sign-in was requested by the test user')
      f.nextGrant = null; f.fullGrant = false
      f.grants.push(owner)
      const token = `postroom-test-only-${owner}-${f.grants.length}`
      f.tokens.set(`Bearer ${token}`, owner)
      return { access_token: token, expires_in: 3600, scope: config.scope }
    } catch (err) { f.errors.push(err.message); return { error: 'access_denied' } }
  }
  f.api = (req, url, bearer) => {
    const owner = f.tokens.get(bearer)
    assert.ok(owner, 'Google request did not use a fresh synthetic Gmail grant')
    const box = boxes[owner], method = req.method(), params = url.searchParams, permission = f.permission
    if (url.href === identity && method === 'GET') return { sub: `synthetic-sub-${owner}`, email: box.email, email_verified: true }
    assert.ok(url.href.startsWith(gmail), `Unrecognized API origin/path: ${url.origin}${url.pathname}`)
    const endpoint = url.pathname.slice(new URL(gmail).pathname.length)
    const format = params.get('format'), fields = params.get('fields')
    if (method === 'GET') {
      const q = params.get('q'), start = params.get('startHistoryId')
      const job = endpoint === 'history' || endpoint === 'profile' && fields !== 'emailAddress' || /newer_than:/.test(q || '') || fields === jobMetadata || fields === 'id,snippet'
      const reply = endpoint.startsWith('threads/') && fields === replyMetadata
      f.reads.push({ owner, endpoint, format, fields, q, start, job, reply })
      if (job) assert.equal(owner, f.scanOwner, `Job scan without this mailbox's opt-in: ${owner} ${endpoint}`)
      if (endpoint === 'profile') {
        if (!job) return { emailAddress: box.email }
        assert.deepEqual([...params], [['fields', 'historyId']]); return { historyId: box.historyId }
      }
      if (endpoint === 'history') {
        assert.ok(box.history.some(entry => entry.id === start), `Unknown or rounded ${owner} history cursor: ${start}`)
        assert.equal(fields, jobHistory); assert.equal(params.get('maxResults'), '100')
        const changes = box.history.filter(entry => BigInt(entry.id) > BigInt(start))
        const offset = Number(params.get('pageToken') || 0)
        // Gmail may return fewer than maxResults. Never let the first page stand in for the entire delta.
        return { historyId: box.historyId, ...(changes.length && { history: changes.slice(offset, offset + 1) }), ...(changes.length > offset + 1 && { nextPageToken: String(offset + 1) }) }
      }
      if (endpoint.startsWith('threads/')) {
        const id = endpoint.slice(8)
        assert.equal(format, 'metadata')
        const rows = [...box.messages.values()].filter(row => row.threadId === id)
        if (reply) {
          assert.equal(owner, f.replyScanOwner, `Reply check outside the active opted-in mailbox: ${owner} ${endpoint}`)
          assert.equal(params.size, 2 + replyHeaders.length)
          assert.deepEqual(params.getAll('metadataHeaders'), replyHeaders)
          return { id, messages: rows.map(row => {
            const { threadId, internalDate, labelIds, payload: { headers } } = messageData(row, format, replyHeaders)
            return { id: row.id, threadId, internalDate, labelIds, payload: { headers } }
          }) }
        }
        assert.equal(fields, 'id,messages(id,threadId,internalDate,labelIds)')
        return { id, messages: rows.map(row => messageData(row, 'minimal')) }
      }
      if (endpoint === 'labels') {
        assert.deepEqual([...params], [['fields', 'labels(id,name,type)']])
        if (permission?.owner === owner && permission.action === 'trash') permission.listed = true
        return { labels: [...box.labels.values()] }
      }
      if (endpoint.startsWith('labels/')) {
        assert.deepEqual([...params], [['fields', 'id,name,type']])
        const label = box.labels.get(endpoint.slice('labels/'.length))
        assert.ok(label, `Unknown ${endpoint} in mailbox ${owner}`)
        if (permission?.owner === owner && permission.action === 'trash' && label.id === permission.marker) permission.readBack = true
        return label
      }
      if (endpoint === 'messages') {
        const labels = params.getAll('labelIds'), q = params.get('q') || ''
        if (/(?:^|[ (])in:spam\b/i.test(q)) labels.push('SPAM')
        if (/(?:^|[ (])in:inbox\b/i.test(q)) labels.push('INBOX')
        let rows = [...box.messages.values()].filter(row => labels.every(l => row.labels.includes(l)))
        if (params.get('includeSpamTrash') !== 'true') rows = rows.filter(row => !row.labels.some(l => ['SPAM', 'TRASH'].includes(l)))
        for (const [term, label] of Object.entries({inbox:'INBOX',sent:'SENT',drafts:'DRAFT',trash:'TRASH',spam:'SPAM'})) if (q.includes(`-in:${term}`)) rows = rows.filter(row => !row.labels.includes(label))
        if (q.includes('late-only')) rows = rows.filter(row => row.title.includes('late-only'))
        if (q.includes('-is:starred')) rows = rows.filter(row => !row.labels.includes('STARRED'))
        if (job) {
          assert.equal(q, 'newer_than:90d -in:drafts'); assert.deepEqual(labels, [])
          assert.equal(params.get('includeSpamTrash'), 'false'); assert.equal(fields, 'messages(id),nextPageToken')
          rows = rows.filter(row => (row.date ?? 1795770000000) >= Date.now() - 90 * 86400000)
        }
        const offset = Number(params.get('pageToken') || 0), limit = Math.min(job ? 5 : Infinity, Number(params.get('maxResults') || 100))
        return { messages: rows.slice(offset, offset + limit).map(row => ({ id: row.id, ...(!job && { threadId: row.threadId }) })), resultSizeEstimate: rows.length, ...(rows.length > offset + limit && { nextPageToken: String(offset + limit) }) }
      }
      if (endpoint === 'drafts') return { drafts: [...box.drafts].map(([id, row]) => ({ id, message: { id: row.id, threadId: row.threadId } })), resultSizeEstimate: box.drafts.size }
      const [kind, id] = endpoint.split('/')
      assert.ok(id && ['messages', 'drafts'].includes(kind) && endpoint === `${kind}/${id}`, `Unexpected GET ${endpoint}`)
      assert.ok(['metadata', 'minimal', 'full'].includes(format), `Unexpected message format ${format}`)
      const row = (kind === 'messages' ? box.messages : box.drafts).get(id)
      assert.ok(row, `Unknown ${kind}/${id} in mailbox ${owner}`)
      if (job) {
        assert.equal(kind, 'messages')
        if (fields === 'id,snippet') {
          assert.equal(format, 'full'); assert.ok(row.omitMetadataSnippet, 'Unnecessary snippet fallback')
          return { id, snippet: row.preview }
        }
        assert.equal(format, 'metadata'); assert.equal(fields, jobMetadata)
        assert.deepEqual(params.getAll('metadataHeaders').sort(), ['Date', 'From', 'Subject', 'To'])
        const { threadId, internalDate, labelIds, snippet, payload } = messageData(row, format, params.getAll('metadataHeaders'))
        return { id, threadId, internalDate, labelIds, ...(!row.omitMetadataSnippet && { snippet }), payload: { headers: payload.headers } }
      }
      const data = messageData(row, format, params.getAll('metadataHeaders'))
      return kind === 'drafts' ? { id, message: data } : data
    }
    const body = req.postDataJSON()
    f.writes.push({ owner, method, endpoint, body })
    assert.equal(method, 'POST', `Unexpected mutation ${method} ${endpoint}`)
    // Even the fake mailbox rejects writes unless the test user just confirmed that operation.
    assert.equal(permission?.owner, owner, `Unconfirmed or wrong-account write: ${endpoint}`)
    if (endpoint === 'drafts' || endpoint === 'messages/send') {
      const draft = endpoint === 'drafts'
      assert.equal(permission.action, draft ? 'save' : 'send')
      f.permission = null
      const mail = outgoing(draft ? body.message?.raw : body.raw)
      assert.equal(mail.to, recipient)
      assert.equal(mail.from, box.email)
      assert.equal(mail.title, draft ? draftSubject : sentSubject)
      assert.equal(mail.body, draft ? draftBody : sentBody)
      const row = box.add(draft ? 'saved-letter' : 'sent-letter', mail.title, [draft ? 'DRAFT' : 'SENT'], mail.body)
      row.to = mail.to; row.from = box.email
      if (!draft) return messageData(row, 'minimal')
      box.drafts.set('saved-draft', row)
      return { id: 'saved-draft', message: messageData(row, 'minimal') }
    }
    if (permission.action === 'direct') {
      const { endpoint: expected, ids, add = [], remove = [] } = permission.steps.shift()
      assert.equal(endpoint, expected)
      assert.deepEqual([...body.ids].sort(), [...ids].sort(), 'Only the chosen messages may change')
      if (endpoint === 'messages/batchDelete') {
        assert.deepEqual(Object.keys(body), ['ids'])
        for (const id of ids) { assert.ok(box.messages.get(id).labels.includes('TRASH'), 'Only Trash may be deleted forever'); box.messages.delete(id) }
      } else {
        assert.deepEqual([body.addLabelIds, body.removeLabelIds], [add, remove])
        for (const id of ids) {
          const row = box.messages.get(id)
          row.labels = [...new Set([...row.labels.filter(l => !remove.includes(l)), ...add])]
          box.record(row, 'labelsAdded', 'labelsRemoved')
        }
      }
      if (!permission.steps.length) f.permission = null
      return undefined
    }
    if (endpoint === 'labels') {
      assert.equal(permission.action, 'trash')
      assert.ok(permission.listed && !permission.marker, 'Check existing labels before creating a single recovery label')
      assert.match(body.name, /^SelfSync-Recovery-[a-zA-Z0-9_-]+$/)
      assert.deepEqual(body, { name: body.name, messageListVisibility: 'hide', labelListVisibility: 'labelHide' })
      assert.ok(![...box.labels.values()].some(label => label.name === body.name), 'Duplicate recovery label name')
      // Opaque provider ID, deliberately not a Label_ prefix or a safely representable JS number.
      const id = `9007199254740993${box.labels.size}`
      box.labels.set(id, { id, name: body.name, type: 'user' }); permission.marker = id
      return { id }
    }
    assert.equal(endpoint, 'messages/batchModify', `Unexpected Gmail write ${endpoint}`)
    const { action, marker, remaining, before } = permission, undo = action === 'undo'
    assert.ok(undo || action === 'trash' && permission.readBack, 'Read back the created label before moving any message')
    assert.equal(box.labels.get(marker)?.type, 'user')
    assert.ok(Array.isArray(body.ids) && body.ids.length > 0 && body.ids.length <= 100)
    assert.equal(new Set(body.ids).size, body.ids.length, 'Repeated message ID in a batch')
    assert.deepEqual([...(undo ? body.removeLabelIds : body.addLabelIds)].sort(), [marker, 'TRASH'].sort())
    for (const id of body.ids) {
      assert.ok(remaining.has(id), `Message outside the remaining confirmed IDs: ${id}`)
      const row = box.messages.get(id)
      if (undo) {
        assert.ok(row.labels.includes('TRASH') && row.labels.includes(marker), 'Undo requires the actual marker on this message')
        assert.deepEqual([...body.addLabelIds].sort(), before[id].filter(l => l === 'INBOX' || l === 'SPAM'))
      } else {
        assert.ok(!row.labels.some(l => ['STARRED', 'IMPORTANT', 'TRASH', 'SENT', 'DRAFT'].includes(l)), `Protected message: ${id}`)
        assert.deepEqual([...body.removeLabelIds].sort(), ['INBOX', 'SPAM'])
      }
    }
    for (const id of body.ids) {
      const row = box.messages.get(id)
      row.labels = [...new Set([...row.labels.filter(l => !body.removeLabelIds.includes(l)), ...body.addLabelIds])]
      box.record(row, 'labelsAdded', 'labelsRemoved'); remaining.delete(id)
    }
    if (!remaining.size) f.permission = null
    return undefined
  }
  return f
}

async function open(browser, origin, width, height, language, theme) {
  const f = fixture()
  const context = await browser.newContext({ viewport: { width, height }, locale: language, colorScheme: theme, isMobile: width <= 1024, hasTouch: width <= 1024, timezoneId: 'Asia/Dhaka', reducedMotion: 'reduce', serviceWorkers: 'block' })
  await context.exposeFunction('__postroomIssueFixtureGrant', f.grant)
  await context.addInitScript(({ origin, language, theme }) => {
    if (location.origin === origin && !localStorage.getItem('selfsync-settings')) localStorage.setItem('selfsync-settings', JSON.stringify({ version: 1, state: { language, theme } }))
    if (location.origin === origin && !localStorage.getItem('selfsync-money-v2')) localStorage.setItem('selfsync-money-v2', JSON.stringify({ version:0, state:{transactions:[],wallets:[{id:'cash',name:'Test cash',type:'cash',currency:'BDT',balance:1000,isDefault:true}]} }))
  }, { origin, language, theme })
  await context.routeWebSocket('**/*', socket => { f.errors.push('Unexpected WebSocket'); socket.close() })
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url())
    const headers = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PUT,OPTIONS', 'cache-control': 'no-store' }
    try {
      if (url.origin === origin) {
        assert.ok(['GET', 'HEAD'].includes(req.method()), `Unexpected local mutation ${req.method()} ${url.pathname}`)
        return await route.continue()
      }
      if (url.href === gis && req.method() === 'GET' && req.resourceType() === 'script') {
        f.gisLoads++
        return await route.fulfill({ contentType: 'application/javascript', body: `window.google = { accounts: { oauth2: { initTokenClient(config) { return { requestAccessToken() { const {scope, prompt, include_granted_scopes} = config; window.__postroomIssueFixtureGrant({scope,prompt,include_granted_scopes}).then(config.callback, config.error_callback) } } } } } }` })
      }
      assert.ok(url.href === identity || url.href.startsWith(gmail), `Blocked external ${req.resourceType()}: ${url.origin}${url.pathname}`)
      if (req.method() === 'OPTIONS') return await route.fulfill({ status: 204, headers })
      const data = f.api(req, url, await req.headerValue('authorization'))
      return await route.fulfill(data === undefined ? { status: 204, headers } : { json: data, headers })
    } catch (err) { f.errors.push(err.message); await route.abort('blockedbyclient').catch(() => {}) }
  })
  const page = await context.newPage()
  page.setDefaultTimeout(20000)
  page.on('pageerror', err => f.errors.push(`Uncaught: ${err.message}`))
  page.on('dialog', async dialog => { f.errors.push(`Unexpected browser ${dialog.type()}`); await dialog.dismiss() })
  context.on('page', popup => { f.errors.push('Unexpected external window or sign-in prompt'); void popup.close() })
  return { context, page, f }
}

const button = (within, name) => within.getByRole('button', { name, exact: true })
const workspace = page => page.locator('.postroom')
const readRow = (page, subject, bn = false) => button(workspace(page), `${bn ? 'পড়ুন:' : 'Read'} ${subject}`)
const dock = page => page.locator('nav.shell-nav')
const workbar = page => workspace(page).locator('.post-workbar')

async function checkLayout(page, language, theme, lastRow) {
  const bn = language === 'bn'
  await page.waitForFunction(({ language, theme }) => document.documentElement.lang === language && document.documentElement.classList.contains('dark') === (theme === 'dark'), { language, theme })
  assert.equal(await page.evaluate(() => window.innerWidth), page.viewportSize().width, 'Layout viewport must match the emulated device')
  if (bn) assert.match(await workspace(page).innerText(), /\p{Script=Bengali}/u, 'Mailbox must use Bengali, not only the shell')
  const nav = dock(page)
  const controls = nav.locator('a:visible,button:visible')
  assert.deepEqual(await nav.getByRole('link').evaluateAll(els => els.map(el => el.getAttribute('href'))),
    ['/tasks/', '/namaz/', '/home/', '/money/', '/settings/'], 'Postroom must keep every primary destination in order')
  assert.equal(await nav.getByRole('button').count(), 0, 'Mail actions must not replace primary navigation')
  await button(workspace(page), bn ? 'অ্যাকাউন্ট পরিচালনা' : 'Manage accounts').waitFor()
  if (lastRow) {
    for (const label of bn ? ['মেইলবক্স', 'চিঠি লিখুন', 'পরিষ্কার'] : ['Mailbox', 'Compose', 'Cleanup']) {
      await button(workbar(page), label).waitFor()
    }
  }
  const targets = await controls.evaluateAll(els => els.map(e => {
    const r = e.getBoundingClientRect()
    return { name: e.textContent.trim(), w: r.width, h: r.height, onScreen: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 }
  }))
  assert.ok(targets.length === 5 && targets.every(t => t.w >= 44 && t.h >= 44 && t.onScreen), `Dock targets: ${JSON.stringify(targets)}`)
  const footer = workspace(page).getByRole('link', { name: bn ? 'Google-এর অনুমতি' : 'Google permissions', exact: true })
  for (const target of [lastRow, footer].filter(Boolean)) {
    await target.waitFor()
    const reachable = await target.evaluate(async el => {
      let scrolled = false
      for (let p = el.parentElement; p; p = p.parentElement) {
        if (/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight) { p.scrollTop = p.scrollHeight; scrolled ||= p.scrollTop > 0 }
      }
      await new Promise(requestAnimationFrame)
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2
      return { scrolled, reachable: [r.top + 2, r.bottom - 2].every(y => el.contains(document.elementFromPoint(x, y))) }
    })
    if (lastRow && page.viewportSize().width <= 390) assert.ok(reachable.scrolled, 'The phone fixture must exercise actual scrolling')
    assert.ok(reachable.reachable, `Scrolled to the end, but the last ${target === footer ? 'footer link' : 'message button'} is behind the dock or clipped`)
  }
  await noOverflow(page)
}

async function noOverflow(page) {
  const widths = await page.evaluate(() => [...document.querySelectorAll('html,body,.shell-content,.postroom,dialog[open]')].filter(el => el.clientWidth).map(el => [el.tagName, el.scrollWidth, el.clientWidth]))
  assert.ok(widths.every(([, scroll, client]) => scroll <= client + 1), `Horizontal overflow (scroll/client): ${JSON.stringify(widths)}`)
}

async function chooseFolder(page, name) {
  await button(workspace(page).getByRole('navigation', { name: 'Mail folders' }), name).click()
}

async function switchTo(page, box) {
  await button(workspace(page), 'Manage accounts').click()
  const menu = page.getByRole('dialog', { name: 'Mail accounts' })
  await button(menu, `Switch to ${box.email}`).click()
  await menu.waitFor({ state: 'hidden' })
  await button(workspace(page), 'Manage accounts').getByText(box.email, { exact: true }).waitFor()
}

async function openLetter(page, box, bn = false) {
  await readRow(page, box.subject, bn).press('Enter')
  const reader = page.getByRole('dialog', { name: bn ? 'চিঠি' : 'Message', exact: true })
  await reader.getByRole('heading', { name: box.subject, exact: true }).waitFor()
  // The list snippet contains only the first sentence; it cannot pass for the opened MIME body.
  await reader.getByText(box.body, { exact: true }).waitFor()
  assert.equal(await reader.locator('[src*="postroom-pixel.invalid"],[srcset*="postroom-pixel.invalid"]').count(), 0, 'The reader must not instantiate remote mail media')
  assert.equal(await reader.getByText('HTML-only alternative', { exact: true }).count(), 0)
  return reader
}

async function readLetter(page, box, { bn = false, whileOpen, followUp = false } = {}) {
  const reader = await openLetter(page, box, bn)
  if (whileOpen) { await whileOpen(); assert.ok(await reader.getByText(box.body, { exact: true }).isVisible(), 'A late response replaced the open B letter') }
  if (followUp) {
    await button(reader, 'Follow up').click()
    const day = await reader.getByLabel('Due date', {exact:true}).inputValue()
    await reader.getByLabel('Task title', {exact:true}).fill('Prepare the reading list')
    await reader.getByLabel('Today’s mail list').selectOption('waiting')
    await reader.getByLabel('Keep a conversation link on this device').check()
    await button(reader,'Save follow-up task').click()
    await reader.getByRole('link',{name:'View follow-up'}).waitFor()
    const task = await page.evaluate(() => JSON.parse(localStorage.getItem('selfsync-tasks')).state.tasks.find(t => t.title === 'Prepare the reading list'))
    assert.equal(task.dueDate,day); assert.equal(task.mailFollowUp.lane,'waiting'); assert.ok(!JSON.stringify(task).includes(box.email) && !JSON.stringify(task).includes(box.body))
  }
  await noOverflow(page)
  await page.keyboard.press('Escape')
  await reader.waitFor({ state: 'hidden' })
}

async function mailMoneyJourney(page, f) {
  const ledger = () => page.evaluate(() => JSON.parse(localStorage.getItem('selfsync-money-v2')).state)
  const before = await ledger(), writes = f.writes.length
  const reader = page.getByRole('dialog',{name:'Message',exact:true}), more = reader.getByText('More actions',{exact:true})
  await readRow(page,f.boxes.a.messages.get('selected-letter').title).click(); await more.click()
  await button(reader,'Remind me to pay a bill').click()
  await reader.getByLabel('Task title',{exact:true}).fill('Pay the paper invoice')
  await button(reader,'Save bill reminder').click(); await reader.getByRole('link',{name:'View follow-up'}).waitFor()
  const task = await page.evaluate(() => JSON.parse(localStorage.getItem('selfsync-tasks')).state.tasks.find(t => t.title === 'Pay the paper invoice'))
  assert.equal(task.category,'finance'); assert.equal(task.mailFollowUp.reminderId,task.reminders[0].id); assert.equal(task.mailFollowUp.source,undefined)
  assert.deepEqual(await ledger(),before,'An unpaid bill must not post to Money')
  await button(reader,'Close').click()
  await readRow(page,'Your workshop receipt').click(); await more.click(); await button(reader,'Record a paid receipt').click()
  const form = reader.getByRole('form',{name:'Review paid receipt'}), save = button(form,'Save expense in Money')
  await button(form,'Cancel').click(); assert.deepEqual(await ledger(),before)
  await more.click(); await button(reader,'Record a paid receipt').click()
  await form.getByLabel('Payment currency').selectOption('BDT'); await form.getByRole('combobox',{name:/^Wallet\b/}).selectOption('cash')
  await form.getByLabel('Amount (BDT)').fill('42.50'); await form.getByLabel('Payment date').fill('2025-11-26')
  assert.ok(await save.isDisabled()); await form.getByRole('checkbox').check(); await save.click()
  await reader.getByText('Expense saved in Money.',{exact:true}).waitFor()
  const after = await ledger(); assert.equal(after.transactions.length,1); assert.equal(after.transactions[0].amount,42.5); assert.equal(after.wallets[0].balance,957.5)
  await button(reader,'Back to message').click(); await more.click(); await button(reader,'Record a paid receipt').click()
  await reader.getByText('An expense has already been recorded from this receipt.',{exact:true}).waitFor()
  assert.deepEqual(await ledger(),after); assert.equal(f.writes.length,writes)
  await button(reader,'Close').click()
}

async function followUpJourney(page, f) {
  const list = page.getByRole('listitem').filter({hasText:'Prepare the reading list'})
  const reader = page.getByRole('dialog',{name:'Message',exact:true}), initial = f.reads.length
  await dock(page).getByRole('link',{name:'Today',exact:true}).click()
  const link = list.getByRole('link',{name:'Open conversation',exact:true}); await link.waitFor()
  assert.equal(f.reads.slice(initial).filter(r => r.format==='full' || r.endpoint.startsWith('threads/')).length,0,'Today must not scan mailboxes')
  await link.click(); await reader.getByRole('heading',{name:f.boxes.a.subject,exact:true}).waitFor()
  assert.deepEqual(f.reads.slice(initial).filter(r => r.endpoint.startsWith('threads/') || r.format==='full').map(r => [r.owner,r.endpoint]),[['a','threads/thread-shared-letter'],['a','messages/shared-letter']])
  await reader.getByRole('link',{name:'View follow-up'}).click()
  const details = page.getByRole('dialog',{name:'Task details',exact:true})
  assert.equal(await details.getByLabel('Task title').inputValue(),'Prepare the reading list')
  await details.getByRole('link',{name:'Open conversation in Postroom'}).click()
  await reader.getByRole('heading',{name:f.boxes.a.subject,exact:true}).waitFor(); await button(reader,'Close').click()
  await dock(page).getByRole('link',{name:'Today',exact:true}).click()
  await list.getByText('Snooze',{exact:true}).click(); await button(list,'Tomorrow').click(); await list.waitFor({state:'hidden'})
  await page.getByRole('link',{name:/Open Postroom/}).click(); await switchTo(page,f.boxes.b)
  console.log('PASS: Today opens the owner’s thread from another active account; Task details link, snooze, unpaid bill and confirmed receipt integrations')
}

async function compose(page, f, owner, sending) {
  await button(workbar(page), 'Compose').click()
  const editor = page.getByRole('dialog')
  const to = editor.getByLabel('To', { exact: true }), subject = editor.getByLabel('Subject', { exact: true }), message = editor.getByLabel('Message', { exact: true })
  await to.waitFor()
  assert.deepEqual(await Promise.all([to.inputValue(), subject.inputValue(), message.inputValue()]), ['', '', ''], 'New editor has no previous mailbox draft')
  assert.ok((await editor.innerText()).includes(f.boxes[owner].email), 'Composer must identify the sending mailbox')
  await to.fill(recipient); await subject.fill(sending ? sentSubject : draftSubject); await message.fill(sending ? sentBody : draftBody)
  await noOverflow(page)
  const start = f.writes.length
  if (sending) {
    await button(editor, 'Send').click()
    const review = editor.getByRole('region', { name: 'Send this letter?' })
    await review.getByText(recipient, { exact: true }).waitFor()
    await review.getByText(sentSubject, { exact: true }).waitFor()
  } else {
    await page.goBack({ waitUntil: 'commit' })
    await editor.getByRole('heading', { name: 'Discard unsaved changes?' }).waitFor()
    await button(editor, 'Keep editing').press('Enter')
    assert.equal(await message.inputValue(), draftBody, 'Browser Back must not lose unsaved text')
  }
  assert.equal(f.writes.length, start, 'Editing, review and Back must not send or save')
  assert.equal(f.permission, null)
  f.permission = { owner, action: sending ? 'send' : 'save' }
  await button(editor, sending ? 'Confirm send' : 'Save draft').click()
  await editor.waitFor({ state: 'hidden' })
  assert.equal(f.permission, null, 'Explicit compose action did not reach Gmail')
}

// Delete straight from a row, the reader and a selection; undo; restore; then permanent deletion behind its own consent.
async function directDelete(page, f) {
  const owner = 'b', box = f.boxes[owner], room = workspace(page), modify = 'messages/batchModify'
  const [one, two] = ['filing-3', 'filing-5'].map(id => box.messages.get(id)), open = box.messages.get('shared-letter')
  const labelsOf = mailbox => Object.fromEntries([...mailbox.messages].map(([id, row]) => [id, [...row.labels].sort()]))
  const before = labelsOf(box), other = labelsOf(f.boxes.a)
  const allow = (...steps) => { assert.equal(f.permission, null); f.permission = { owner, action: 'direct', steps } }
  const toTrash = ids => ({ endpoint: modify, ids, add: ['TRASH'], remove: ['INBOX', 'SPAM'] })
  const undo = ids => ({ endpoint: modify, ids, add: ['INBOX'], remove: ['TRASH'] })
  const gone = row => readRow(page, row.title).waitFor({ state: 'detached' })

  await chooseFolder(page, 'Inbox')
  await readRow(page, one.title).waitFor()
  allow(toTrash([one.id]))
  await button(room, `Move to Trash: ${one.title}`).click(); await gone(one)
  await room.getByText('Moved to Trash.', { exact: true }).waitFor()
  await noOverflow(page)
  allow(undo([one.id])); await button(room, 'Undo').click()
  await room.getByText('Put back.', { exact: true }).waitFor(); await readRow(page, one.title).waitFor()

  const reader = await openLetter(page, box)
  allow(toTrash([open.id])); await button(reader, 'Delete').click()
  await reader.waitFor({ state: 'hidden' }); await gone(open)
  allow(undo([open.id])); await button(room, 'Undo').click(); await readRow(page, open.title).waitFor()
  assert.deepEqual(labelsOf(box), before, 'Undo must put both letters back exactly')

  await chooseFolder(page, 'Spam')
  const starred = box.messages.get('untouched-spam')
  await button(room, `Move to Trash: ${starred.title}`).click()
  const guard = page.getByRole('dialog', { name: 'Check before deleting', exact: true })
  await guard.waitFor(); await button(guard, 'Cancel').click(); await guard.waitFor({ state: 'hidden' })
  await readRow(page, starred.title).waitFor()

  await chooseFolder(page, 'Inbox')
  for (const row of [one, two]) await room.getByRole('checkbox', { name: `Select ${row.title}`, exact: true }).check()
  await room.getByText('2 selected', { exact: true }).waitFor(); await noOverflow(page)
  if (process.argv.includes('--screenshots')) await page.screenshot({ path: path.resolve(__dirname, '../android/app/build/reports/postroom/selecting.png'), animations: 'disabled' })
  allow(toTrash([one.id, two.id])); await button(room, 'Move 2 messages to Trash').click()
  await room.getByText('2 messages moved to Trash.', { exact: true }).waitFor(); await gone(one); await gone(two)

  await chooseFolder(page, 'Trash')
  allow({ endpoint: modify, ids: [one.id], add: ['INBOX'], remove: ['TRASH'] })
  await button(room, `Restore ${one.title}`).click(); await gone(one)
  await room.getByText('Restored from Trash.', { exact: true }).waitFor()
  const writes = f.writes.length
  await button(room, `Delete forever: ${two.title}`).click()
  const consent = page.getByRole('dialog', { name: 'Google permission needed', exact: true })
  await consent.waitFor(); await noOverflow(page)
  f.nextGrant = owner; f.fullGrant = true
  await button(consent, 'Continue to Google').click()
  const purge = page.getByRole('dialog', { name: 'Delete forever?', exact: true })
  await purge.getByText(two.title, { exact: true }).waitFor()
  assert.equal(f.writes.length, writes, 'Granting access must not delete anything by itself')
  if (process.argv.includes('--screenshots')) await page.screenshot({ path: path.resolve(__dirname, '../android/app/build/reports/postroom/purge.png'), animations: 'disabled' })
  await button(purge, 'Cancel').click(); await purge.waitFor({ state: 'hidden' })
  await button(room, `Delete forever: ${two.title}`).click(); await purge.waitFor()
  allow({ endpoint: 'messages/batchDelete', ids: [two.id] })
  await button(purge, 'Delete forever').click()
  await room.getByText('1 message deleted forever.', { exact: true }).waitFor(); await gone(two)
  await button(room, 'Empty Trash').click()
  const empty = page.getByRole('dialog', { name: 'Empty Trash?', exact: true })
  await empty.getByText('1 message will be deleted. This cannot be undone.', { exact: true }).waitFor()
  await button(empty, 'Cancel').click(); await empty.waitFor({ state: 'hidden' })
  const { [two.id]: _deleted, ...expected } = before
  assert.deepEqual(labelsOf(box), expected, 'Exactly one letter is gone; everything else is where it started')
  assert.deepEqual(labelsOf(f.boxes.a), other, 'The other mailbox must not change')
  assert.equal(f.permission, null)
  console.log('PASS: direct delete from row, reader and selection; Undo; starred check; restore; separate consent before permanent deletion')
}

async function reviewedTrash(page, f, source) {
  const owner = 'b', box = f.boxes[owner], room = workspace(page)
  const folder = 'Spam', ids = ['spam-letter']
  const targets = ids.map(id => box.messages.get(id)), count = ids.length, start = f.writes.length
  const labelsOf = mailbox => Object.fromEntries([...mailbox.messages].map(([id, row]) => [id, [...row.labels].sort()]))
  const before = labelsOf(box), other = labelsOf(f.boxes.a), oldTrash = box.messages.get('untouched-trash')
  const desk = room.getByRole('region', { name: 'Cleaning desk', exact: true })
  const preview = desk.getByRole('region', { name: 'Review results', exact: true })
  const confirm = desk.getByRole('region', { name: /^Move up to 1 reviewed messages? to Trash\?$/ })
  const listReads = () => f.reads.filter(r => r.endpoint === 'messages').length

  async function enterReview() {
    for (const row of targets) await readRow(page, row.title).waitFor()
    let launcher
    if (source === 'command') {
      await switchTo(page, f.boxes.a)
      await page.getByRole('navigation', { name: 'Main navigation', exact: true }).getByRole('link', { name: 'Today', exact: true }).click()
      await button(page, 'Command').click()
      const input = page.getByRole('dialog', { name: 'Command', exact: true })
      const beforeCommand = f.reads.length
      await input.getByLabel('Command text', { exact: true }).fill(`Clean spam for ${box.email}`)
      await button(input, 'Review command').click()
      await input.getByText(box.email, { exact: true }).waitFor()
      assert.equal(f.reads.length, beforeCommand, 'The command panel must not read Gmail before the mailbox is reviewed')
      launcher = button(input, 'Review Spam in Mail')
    } else {
      const starred = box.messages.get('untouched-spam')
      await readRow(page, starred.title).waitFor()
      launcher = button(room, 'Review Spam folder')
    }
    const readStart = f.reads.length
    await launcher.click()
    await preview.getByText(box.email, { exact: true }).waitFor()
    for (const row of targets) await preview.getByText(row.title, { exact: true }).waitFor()
    const reads = f.reads.slice(readStart)
    assert.ok(reads.every(r => r.owner === owner), 'Review escaped the active mailbox')
    const searches = reads.filter(r => r.endpoint === 'messages')
    assert.equal(searches.length, 1); assert.match(searches[0].q, /\bin:spam\b/)
    if (source === 'command') {
      assert.equal(new URL(page.url()).search, '', 'The command and mailbox identity must not be in the URL')
      await desk.getByRole('region', { name: 'Spam command progress', exact: true }).getByText('Ready for review. Confirm before moving mail.', { exact: true }).waitFor()
    }
    await button(preview, 'Move to Trash').click()
    await confirm.getByText(box.email, { exact: true }).waitFor()
    await button(confirm, 'Confirm move to Trash').and(page.locator(':enabled')).waitFor()
    assert.equal(f.writes.length, start, 'Opening, selecting and reviewing must not write to Gmail')
  }

  await chooseFolder(page, folder)
  await enterReview()
  await button(confirm, 'Cancel').click()
  await confirm.waitFor({ state: 'hidden' })
  await button(desk, 'Back to mailbox').click()
  if (source === 'command') await chooseFolder(page, folder)
  await readRow(page, targets[0].title).waitFor()
  assert.equal(f.writes.length, start, 'Cancel must not create a label or move a message')
  assert.deepEqual(labelsOf(box), before)

  // Open a fresh review from the original UI, not a continuation of the cancelled one.
  await enterReview()
  const beforeMove = listReads(), move = { owner, action: 'trash', remaining: new Set(ids), before }
  assert.equal(f.permission, null); f.permission = move
  await button(confirm, 'Confirm move to Trash').click()
  const entries = desk.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Spam', exact: true }) })
  const moved = entries.filter({ hasText: `${count} moved, 0 restored` })
  await button(moved, 'Undo / check').waitFor()
  if (source === 'command') await desk.getByRole('region', { name: 'Spam command progress', exact: true }).getByText('Result ready. See the recovery ledger.', { exact: true }).waitFor()
  assert.equal(f.permission, null, 'Not all confirmed IDs reached Gmail')
  assert.equal(listReads(), beforeMove, 'Moving mail must not re-run a reviewed search')
  const operationId = box.labels.get(move.marker).name.slice('SelfSync-Recovery-'.length)
  const operationKey = `selfsync-gmail-op-v1:synthetic-sub-${owner}:${operationId}`
  const record = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), operationKey)
  assert.equal(record?.id, operationId, 'Recovery name must contain the actual saved operation ID')
  assert.equal(record.marker, move.marker, 'The journal must preserve the exact opaque Gmail label ID')
  const expected = { ...before }
  for (const id of ids) expected[id] = [...before[id].filter(l => l !== 'INBOX' && l !== 'SPAM'), move.marker, 'TRASH'].sort()
  assert.deepEqual(labelsOf(box), expected, 'Only the confirmed messages may move; preserve every other label')
  assert.deepEqual(labelsOf(f.boxes.a), other, 'Same-ID mail in the other account must not move')

  await button(desk, 'Back to mailbox').click()
  if (source === 'command') await chooseFolder(page, folder)
  await room.getByRole('heading', { name: folder, exact: true }).waitFor()
  await chooseFolder(page, 'Trash')
  for (const row of [oldTrash, ...targets]) await readRow(page, row.title).waitFor()
  const trashRows = room.getByRole('list', { name: 'Messages', exact: true }).getByRole('listitem')
  assert.equal(await trashRows.count(), count + 1, 'Trash must show only prior Trash and the newly moved rows')
  await button(workbar(page), 'Cleanup').click()
  const beforeUndo = listReads(), writes = f.writes.length
  await button(moved, 'Undo / check').click()
  const undo = desk.getByRole('region', { name: `Undo this ${count}-message cleanup?`, exact: true })
  await undo.getByText(box.email, { exact: true }).waitFor()
  assert.equal(f.writes.length, writes, 'Undo preview must not mutate Gmail')
  f.permission = { owner, action: 'undo', remaining: new Set(ids), before, marker: move.marker }
  await button(undo, 'Confirm Undo').click()
  await page.waitForFunction(({ key, count }) => {
    const operation = JSON.parse(localStorage.getItem(key))
    return operation?.entries?.length === count && operation.entries.every(entry => entry.state === 'restored')
  }, { key: operationKey, count })
  assert.equal(f.permission, null, 'Undo must cover every confirmed ID')
  assert.equal(listReads(), beforeUndo, 'Undo must not search for new IDs')
  assert.deepEqual(labelsOf(box), before, 'Undo must restore each original location and preserve other labels, including old Trash')
  assert.deepEqual(labelsOf(f.boxes.a), other)
  await button(desk, 'Back to mailbox').click()
  await readRow(page, oldTrash.title).waitFor()
  assert.equal(await trashRows.count(), 1, 'Only the unrelated old Trash remains after Undo')
  await chooseFolder(page, folder)
  for (const row of targets) await readRow(page, row.title).waitFor()
}

// Hold responses whose bytes have already arrived. Aborting pending network I/O alone
// cannot win this race: the account must still be checked before results enter the UI.
async function holdMessageReads(page, keys, base = gmail + 'messages/') {
  await page.evaluate(({ base, keys }) => {
    const fetchNow = window.fetch
    const needed = new Set(keys)
    window.__latePostroom = { gates: [], delivered: 0 }
    window.fetch = async (...args) => {
      const response = await fetchNow(...args)
      if (!response.url.startsWith(base)) return response
      const url = new URL(response.url), key = url.pathname.split('/').pop() + '/' + url.searchParams.get('format')
      if (!needed.delete(key)) return response
      if (!needed.size) window.fetch = fetchNow
      const completed = new Response(await response.arrayBuffer(), { status: response.status, headers: response.headers })
      Object.defineProperty(completed, 'url', { value: response.url })
      await new Promise(resolve => window.__latePostroom.gates.push(resolve))
      window.__latePostroom.delivered++
      return completed
    }
  }, { base, keys })
}

async function releaseMessageReads(page, count) {
  await page.evaluate(() => window.__latePostroom.gates.forEach(release => release()))
  await page.waitForFunction(n => window.__latePostroom.delivered === n, count)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
}

async function watchMailbox(page, email, forbidden, identity = '.postroom') {
  await page.evaluate(({ email, forbidden, identity }) => {
    window.__latePostroomLeak = false
    const watch = () => {
      if (!document.querySelector(identity)?.innerText.includes(email)) return
      const text = document.body.innerText
      if (forbidden.some(s => text.includes(s))) window.__latePostroomLeak = true
    }
    window.__postroomObserver = new MutationObserver(watch)
    window.__postroomObserver.observe(document.body, { childList: true, subtree: true, characterData: true })
  }, { email, forbidden, identity })
}

async function assertNoMailboxLeak(page) {
  assert.equal(await page.evaluate(() => { window.__postroomObserver.disconnect(); return Boolean(window.__latePostroomLeak) }), false, 'Another account\'s content rendered in the active mailbox')
}

async function lateSearch(page, f) {
  const { a, b } = f.boxes
  await holdMessageReads(page, ['shared-letter/full', 'late-a/metadata'])
  await readRow(page, a.subject).press('Enter')
  await page.waitForFunction(() => window.__latePostroom.gates.length === 1)
  await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'hidden' })
  const search = workspace(page).getByRole('searchbox', { name: 'Search mail' })
  await search.fill('late-only'); await search.press('Enter')
  await page.waitForFunction(() => window.__latePostroom.gates.length === 2)
  assert.ok(f.reads.some(r => r.owner === 'a' && r.endpoint === 'messages' && r.q === 'late-only'))
  await watchMailbox(page, b.email, [lateSubject, a.subject, a.body, draftSubject, draftBody])
  await switchTo(page, b)
  await readRow(page, b.subject).waitFor()
  assert.equal(await search.inputValue(), '', 'A search leaked into B')
  await readLetter(page, b, { whileOpen: () => releaseMessageReads(page, 2) })
  await readRow(page, b.subject).waitFor()
  await assertNoMailboxLeak(page)
  assert.equal(await readRow(page, lateSubject).count(), 0)
}

async function journey(page, f) {
  const room = workspace(page), { a, b } = f.boxes
  const manage = button(room, 'Manage accounts'), menu = page.getByRole('dialog', { name: 'Mail accounts' })
  const saved = button(room, `Open draft: ${draftSubject}`)
  await readLetter(page, a, {followUp:true})
  await mailMoneyJourney(page,f)
  await compose(page, f, 'a', false)
  await chooseFolder(page, 'Drafts'); await saved.waitFor()

  await manage.press('Enter'); await menu.waitFor()
  await page.keyboard.press('Tab')
  assert.ok(await menu.evaluate(el => el.contains(document.activeElement)), 'Tab focus escaped the account dialog')
  await page.keyboard.press('Escape'); await menu.waitFor({ state: 'hidden' })
  assert.ok(await manage.evaluate(el => document.activeElement === el), 'Escape must return focus to Manage accounts')
  await manage.click()
  f.nextGrant = 'b'
  await button(menu, 'Add Gmail account').click()
  await readRow(page, b.subject).waitFor()
  assert.equal(await readRow(page, a.subject).count(), 0)
  await chooseFolder(page, 'Drafts'); await room.getByText('No drafts in this mailbox.', { exact: true }).waitFor()
  assert.equal(await saved.count(), 0, 'B must not list A drafts')
  await compose(page, f, 'b', true)
  await chooseFolder(page, 'Sent'); await readRow(page, sentSubject).waitFor()
  await chooseFolder(page, 'Inbox'); await readRow(page, b.subject).waitFor()

  await switchTo(page, a)
  await saved.waitFor() // A left Drafts; B last used Inbox.
  await saved.click()
  const draft = page.getByRole('dialog', { name: 'Gmail draft' })
  await draft.getByLabel('Message', { exact: true }).waitFor()
  assert.equal(await draft.getByLabel('Message', { exact: true }).inputValue(), draftBody)
  assert.equal(await draft.getByLabel('Subject', { exact: true }).inputValue(), draftSubject)
  await page.keyboard.press('Escape'); await draft.waitFor({ state: 'hidden' })
  await chooseFolder(page, 'Inbox'); await readRow(page, a.subject).waitFor()
  await lateSearch(page, f)
  assert.deepEqual(f.grants, ['a', 'b'], 'Switching a live mailbox must never request a new grant')
  assert.deepEqual(f.reads.filter(r => r.endpoint === 'profile').map(r => r.owner), ['a', 'b'])
  assert.deepEqual(f.writes.filter(w => w.endpoint.endsWith('/send')).map(w => w.owner), ['b'])
  console.log('PASS: two explicit grants; isolated inbox, MIME reader and saved draft; late A list and reader discarded under B; exactly one confirmed B send')

  await followUpJourney(page,f)

  await directDelete(page, f)
  for (const source of ['spam', 'command']) await reviewedTrash(page, f, source)
  await switchTo(page, a)
  await button(workbar(page), 'Cleanup').click()
  await room.getByText('No saved cleanups for this mailbox.', { exact: true }).waitFor()
  const privateValues = [a.body, b.body, draftBody, draftSubject, sentSubject, sentBody, ...[...f.tokens.keys()].map(header => header.slice('Bearer '.length))]
  assert.ok(await page.evaluate(values => {
    const data = JSON.stringify([localStorage, sessionStorage])
    return values.every(value => !data.includes(value))
  }, privateValues), 'Storage must not contain bearer tokens, reader bodies or draft/send content')
  const beforeReload = f.reads.length
  await page.reload({ waitUntil: 'domcontentloaded' })
  await button(room, 'Connect Gmail').waitFor()
  await button(room, 'Manage accounts').click()
  await button(menu, `Reconnect ${a.email}`).waitFor(); await button(menu, `Reconnect ${b.email}`).waitFor()
  assert.deepEqual(f.grants, ['a', 'b', 'b'], 'Reload must not automatically reconnect')
  assert.equal(f.reads.length, beforeReload, 'Local roster must not trigger a mailbox read')
  assert.equal(f.writes.filter(w => w.endpoint.endsWith('/send')).length, 1, 'Send must never replay')
  console.log('PASS: independent Cancel and Confirm for a Spam review and command; verified thin label replies, exact Trash contents and Undo; reload retained only disconnected identities')

  await page.clock.install()
  f.nextGrant = 'a'; await button(menu, `Reconnect ${a.email}`).click()
  await button(workbar(page), 'Compose').click()
  const editor = page.getByRole('dialog', {name:'New letter'})
  const interrupted = 'Resume this A-only text after expiry.'
  await editor.getByLabel('To', {exact:true}).fill(recipient)
  await editor.getByLabel('Message', {exact:true}).fill(interrupted)
  const writes = f.writes.length
  await page.clock.fastForward(3601000)
  await editor.waitFor({state:'hidden'})
  await button(room, 'Manage accounts').click(); f.nextGrant = 'b'; await button(menu, `Reconnect ${b.email}`).click()
  await readRow(page, b.subject).waitFor()
  assert.equal(await room.getByRole('region',{name:'Interrupted letter'}).count(),0)
  await button(room,'Manage accounts').click(); f.nextGrant='a'; await button(menu, `Reconnect ${a.email}`).click()
  await button(workbar(page),'Compose').click()
  await room.getByText('Resume or discard this mailbox’s interrupted letter before starting another.',{exact:true}).waitFor()
  assert.equal(await editor.count(),0,'Ordinary Compose must not silently restore an earlier recipient')
  await button(room,'Resume unsent text').click()
  await editor.getByLabel('Message',{exact:true}).waitFor()
  assert.equal(await editor.getByLabel('Message',{exact:true}).inputValue(),interrupted)
  assert.equal(await editor.getByLabel('To',{exact:true}).inputValue(),recipient)
  await page.keyboard.press('Escape'); await button(editor,'Discard changes').click()
  await editor.waitFor({state:'hidden'})
  assert.equal(await room.getByRole('region',{name:'Interrupted letter'}).count(),0)
  assert.equal(f.writes.length,writes,'Session interruption and recovery must never save or resend automatically')
  assert.ok(await page.evaluate(value=>!JSON.stringify([localStorage,sessionStorage]).includes(value),interrupted))
  console.log('PASS: expiry preserves an unsent RAM copy for A only; reconnect and discard cause no provider writes or persistent content')
}

async function jobJourney(page, f) {
  const { a, b } = f.boxes, start = f.reads.length, writes = f.writes.length, grants = [...f.grants], letters = []
  const room = workspace(page), entry = button(room, 'Job applications'), panel = room.getByRole('region', { name: 'Job Applications', exact: true })
  const enable = button(panel, 'Enable job tracking'), sync = button(panel, 'Sync applications'), cards = panel.getByRole('article')
  const primary = panel.getByRole('article', { name: 'Canopy Press Software Engineer', exact: true })
  const sibling = panel.getByRole('article', { name: 'Canopy Press Production Editor', exact: true })
  const manual = panel.getByRole('article', { name: 'Northshore Archive Catalogue Editor', exact: true })
  const corrected = panel.getByRole('article', { name: 'Canopy Press Press Systems Engineer', exact: true })
  const reader = page.getByRole('dialog', { name: 'Message', exact: true }), contact = 'Canopy Press <hiring@canopypress.example.test>'
  const key = owner => `selfsync-gmail-jobs-v1:synthetic-sub-${owner}`
  const book = owner => page.evaluate(k => JSON.parse(localStorage.getItem(k)), key(owner))
  const synced = () => page.waitForFunction(([k, cursor]) => JSON.parse(localStorage.getItem(k))?.historyId === cursor, [key('a'), a.historyId])
  function deliver(box, id, threadId, hoursAgo, labels, title, excerpt, correspondent = contact) {
    const sent = labels.includes('SENT')
    const row = box.add(id, title, labels, `Private ${box.name} MIME body for ${id}.`, 'text/plain', {
      threadId, date: Date.now() - hoursAgo * 3600000, from: sent ? box.email : correspondent, to: sent ? correspondent : box.email,
      preview: `${excerpt} Private ${box.name} excerpt for ${id}.`,
    })
    letters.push(row); return row
  }
  async function stages(card, expected) {
    const disclosure = card.getByText('Stage history', { exact: true })
    await disclosure.click()
    const items = card.getByRole('listitem')
    assert.equal(await items.count(), expected.length, 'One chronological entry per stage on the same card')
    for (const [i, label] of expected.entries()) await items.nth(i).getByText(label, { exact: true }).waitFor()
    await disclosure.click()
  }

  // None of these letters went through Postroom's composer. The acknowledgement is archived but still unread.
  const thread = 'thread-canopy-role', other = 'thread-canopy-editor'
  deliver(a, 'job-sent', thread, 96, ['SENT'], 'Application for Software Engineer at Canopy Press', 'I am applying for the Software Engineer role at Canopy Press.')
  const ack = deliver(a, 'job-ack', thread, 72, ['UNREAD'], 'Application received: Software Engineer at Canopy Press', 'We have received your application.')
  deliver(a, 'job-editor', other, 48, ['SENT'], 'Application for Production Editor at Canopy Press', 'Please consider my application for the Production Editor role.')
  const alert = deliver(a, 'job-alert', 'thread-alert', 30, ['INBOX', 'UNREAD'], 'Weekly job alert: 12 recommended jobs', 'Your weekly job digest is ready.', 'Job Alerts <alerts@board.example.test>')
  const recruiter = deliver(a, 'job-recruiter', 'thread-recruiter', 24, ['INBOX', 'UNREAD'], 'A note about your profile', 'I came across your profile and would love to discuss an opening on our team.', 'Juniper Search <recruiter@juniper.example.test>')
  recruiter.omitMetadataSnippet = true
  // The exact Gmail message AND thread IDs denote unrelated correspondence in B.
  const birch = deliver(b, ack.id, thread, 2, ['INBOX'], 'Birch catalogue discussion', 'Here is the revised circulation list.', 'Archive Desk <desk@archive.example.test>')

  await switchTo(page, b); await readRow(page, birch.title).waitFor(); await entry.click(); await enable.waitFor()
  assert.equal(await cards.count(), 0)
  await button(workbar(page), 'Mailbox').click(); await readRow(page, birch.title).click()
  await reader.getByText(birch.content, { exact: true }).waitFor(); await reader.getByText('More actions', { exact: true }).click()
  await button(reader, 'Track as job application').click()
  const form = reader.getByRole('form', { name: 'Track this conversation', exact: true })
  await form.getByLabel('Company (optional)').fill('Northshore Archive'); await form.getByLabel('Role (optional)').fill('Catalogue Editor')
  await form.getByLabel('Application stage').selectOption('applied')
  assert.equal(await book('b'), null, 'Reviewing manual tracking is not consent to store or scan')
  await button(form, 'Save application').click(); await reader.getByText('Job application saved.', { exact: true }).waitFor()
  await button(reader, 'Close').click(); await entry.click(); await manual.waitFor(); await enable.waitFor()
  const manualBook = await book('b')
  assert.equal(manualBook.enabled, false); assert.equal(manualBook.historyId, null)
  await switchTo(page, a); await readRow(page, a.subject).waitFor(); await entry.click(); await enable.waitFor()
  assert.equal(await cards.count(), 0, 'B\'s manual card must not appear in A')
  assert.equal(f.reads.filter(r => r.job).length, 0, 'Connecting, visiting the tab and manually adding must never scan either account')

  const initial = f.reads.length, baseline = a.historyId
  f.scanOwner = 'a'; await enable.click(); await synced(); await primary.waitFor(); await sibling.waitFor()
  const cold = f.reads.slice(initial)
  assert.ok(cold.every(r => r.job && r.owner === 'a'), 'A scan must not open a reader, fetch MIME, or touch B')
  assert.ok(cold[0].endpoint === 'profile' && cold.some(r => r.endpoint === 'messages') && cold.some(r => r.endpoint === 'history' && r.start === baseline))
  assert.deepEqual(cold.filter(r => r.format === 'full').map(r => [r.endpoint, r.fields]), [[`messages/${recruiter.id}`, 'id,snippet']], 'Only the omitted preview may be fetched, never a MIME payload')
  assert.equal(await cards.count(), 3, 'One card per application plus one uncertain recruiter, never a job-alert card')
  await stages(primary, ['Applied', 'Application received'])
  await primary.getByText('Application received', { exact: true }).filter({ visible: true }).waitFor()
  const related = primary.locator('summary').filter({hasText:'Related messages'})
  await related.click(); await primary.getByRole('button',{name:/^Sent message/}).click()
  await reader.getByText(a.messages.get('job-sent').content,{exact:true}).waitFor(); await button(reader,'Close').click(); await related.click()
  await button(panel, 'Waiting for reply').click(); assert.equal(await cards.count(), 2)
  await button(panel, 'Needs review').click(); assert.equal(await cards.count(), 1)
  assert.match(await cards.innerText(), /recruiter got in touch/i); await button(cards, 'Confirm application').waitFor()
  const rows = (await book('a')).rows
  assert.ok(rows.some(r => r.id === recruiter.id && r.decision === 'review')); assert.ok(!rows.some(r => r.id === alert.id))
  await button(panel, 'All').click(); await noOverflow(page)

  await button(sibling, 'Dismiss').click()
  await button(page.getByRole('dialog', { name: 'Dismiss this application?' }), 'Dismiss application').click(); await sibling.waitFor({ state: 'hidden' })
  await button(primary, 'Edit details').click()
  const edit = page.getByRole('dialog', { name: 'Edit details', exact: true })
  await edit.getByLabel('Role', { exact: true }).fill('Press Systems Engineer'); await button(edit, 'Save changes').click(); await corrected.waitFor()
  const interview = deliver(a, 'job-interview', thread, 6, ['INBOX', 'UNREAD'], 'Interview invitation: Software Engineer at Canopy Press', 'We would like to invite you to interview for the Software Engineer role at Canopy Press.')
  const dismissedReply = deliver(a, 'job-editor-reply', other, 4, ['INBOX', 'UNREAD'], 'Application received: Production Editor at Canopy Press', 'Thank you for applying for the Production Editor role.')
  const deltaStart = f.reads.length
  await sync.click(); await synced(); await corrected.getByText('Interview', { exact: true }).filter({ visible: true }).waitFor()
  const delta = f.reads.slice(deltaStart)
  assert.ok(delta.every(r => r.job && r.owner === 'a' && (r.endpoint === 'history' || r.format === 'metadata')), 'Delta must not re-run the cold search or fetch a body')
  assert.deepEqual(delta.filter(r => r.endpoint === 'history').map(r => r.start), [baseline, baseline], 'Consume both history pages at the previous opaque cursor')
  assert.deepEqual(delta.filter(r => r.format === 'metadata').map(r => r.endpoint).sort(), [dismissedReply, interview].map(r => `messages/${r.id}`).sort())
  await stages(corrected, ['Applied', 'Application received', 'Interview'])
  assert.equal(await cards.count(), 2); assert.equal(await sibling.count(), 0, 'New mail on a dismissed thread must not resurrect it')

  const taskTitle = 'Prepare for the press interview'
  await button(corrected, 'Follow up in 5 days').click()
  const reminder = page.getByRole('dialog', { name: 'Follow up in 5 days', exact: true })
  await reminder.getByLabel('Task title').fill(taskTitle)
  assert.ok(!await reminder.getByLabel('Keep a conversation link on this device').isChecked())
  await button(reminder, 'Save follow-up task').click(); await corrected.getByRole('link', { name: 'Open task', exact: true }).waitFor()
  const { task, due, noon } = await page.evaluate(title => {
    const day = new Date(); day.setDate(day.getDate() + 5); day.setHours(12, 0, 0, 0)
    return { task: JSON.parse(localStorage.getItem('selfsync-tasks')).state.tasks.find(t => t.title === title),
      due: [day.getFullYear(), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0')].join('-'), noon: day.getTime() }
  }, taskTitle)
  assert.equal(task.dueDate, due); assert.equal(task.mailFollowUp.lane, 'waiting'); assert.equal(task.mailFollowUp.source, undefined)
  assert.equal(task.reminders.length, 1); assert.equal(task.mailFollowUp.reminderId, task.reminders[0].id)

  const beforeRace = await book('a')
  const offer = deliver(a, 'job-late-offer', thread, 1, ['INBOX', 'UNREAD'], 'Job offer: Software Engineer at Canopy Press', 'We are pleased to offer you the Software Engineer position.')
  await holdMessageReads(page, [`${offer.id}/metadata`]); await sync.click()
  await page.waitForFunction(() => window.__latePostroom.gates.length === 1)
  await watchMailbox(page, b.email, ['Canopy Press', 'Press Systems Engineer', offer.content], '.post-identity')
  await switchTo(page, b); await readRow(page, birch.title).waitFor(); await entry.click(); await manual.waitFor(); await enable.waitFor()
  await releaseMessageReads(page, 1)
  assert.equal(await cards.count(), 1); assert.deepEqual(await book('a'), beforeRace, 'A stale scan must not publish a checkpoint after switching to B')
  assert.deepEqual(await book('b'), manualBook, 'A stale scan must not replace B\'s same-ID manual record')
  const source = f.reads.length
  await button(manual, 'Open source').click(); await reader.getByText(birch.content, { exact: true }).waitFor()
  assert.deepEqual(f.reads.slice(source).filter(r => r.endpoint.startsWith('threads/') || r.format === 'full').map(r => [r.owner, r.endpoint]), [['b', `threads/${thread}`], ['b', `messages/${birch.id}`]])
  await button(reader, 'Close').click(); await assertNoMailboxLeak(page)

  const reload = f.reads.length
  await page.reload({ waitUntil: 'domcontentloaded' }); await button(room, 'Connect Gmail').waitFor()
  assert.equal(f.reads.length, reload); assert.deepEqual(f.grants, grants, 'A persisted opt-in is not a Gmail grant')
  await button(room, 'Manage accounts').click(); f.nextGrant = 'a'
  await button(page.getByRole('dialog', { name: 'Mail accounts' }), `Reconnect ${a.email}`).click()
  await synced(); await entry.click(); await corrected.waitFor(); await sync.waitFor()
  assert.deepEqual(f.grants, [...grants, 'a']); assert.equal(await manual.count() + await sibling.count() + await primary.count(), 0)
  await stages(corrected, ['Applied', 'Application received', 'Interview', 'Offer'])
  const resumed = f.reads.slice(reload).filter(r => r.job)
  assert.ok(resumed.some(r => r.endpoint === 'history' && r.start === beforeRace.historyId) && !resumed.some(r => r.endpoint === 'messages' || r.endpoint === 'profile'), 'Reconnect must resume the persisted cursor, not rescan')
  assert.ok(f.reads.filter(r => r.job).every(r => r.owner === 'a')); assert.deepEqual(await book('b'), manualBook)
  assert.deepEqual(f.reads.slice(start).filter(r => r.format === 'full' && r.fields !== 'id,snippet').map(r => [r.owner, r.endpoint]), [['b', `messages/${birch.id}`],['a','messages/job-sent'],['b', `messages/${birch.id}`]], 'Only explicitly selected A/B letters may fetch MIME')
  for (const row of [ack, recruiter, alert, interview, dismissedReply, offer]) assert.ok(row.labels.includes('UNREAD'), `Job scanning marked ${row.id} as read`)
  const privateValues = [...letters.flatMap(row => [row.title, row.preview, row.content]), 'hiring@canopypress.example.test', ...[...f.tokens.keys()].map(h => h.slice('Bearer '.length))]
  assert.ok(await page.evaluate(values => {
    const data = JSON.stringify([localStorage, sessionStorage]); return values.every(value => !data.includes(value))
  }, privateValues), 'Raw subjects, previews, bodies, correspondents and grants must not be persisted')

  const homeStart = f.reads.length
  await dock(page).getByRole('link', { name: 'Today', exact: true }).click()
  const today = page.getByRole('region', { name: 'Today’s mail', exact: true })
  const dueRow = today.getByRole('region', { name: /^Waiting for reply/ }).getByRole('listitem').filter({ hasText: taskTitle })
  await today.waitFor(); assert.equal(await dueRow.count(), 0, 'A five-day follow-up is not due yet')
  await page.clock.setSystemTime(new Date(noon)); await page.reload({ waitUntil: 'domcontentloaded' })
  await dueRow.getByRole('link', { name: 'Task details', exact: true }).waitFor()
  assert.equal(await dueRow.locator('time').getAttribute('datetime'), due); assert.equal(await dueRow.getByRole('link', { name: 'Open conversation' }).count(), 0)
  assert.equal(f.reads.length, homeStart, 'Today must use the saved reminder without checking Gmail')
  assert.equal(f.writes.length, writes, 'All job scanning, corrections and reminders must leave Gmail untouched')
  console.log('PASS: A-only opt-in, grouped external application and interview, two-page delta, persistent corrections, B-only manual source, late-scan isolation and five-day Today reminder; no Gmail writes')
}

async function replyJourney(browser, origin) {
  const { context, page, f } = await open(browser, origin, 320, 640, 'en', 'dark')
  const { a, b } = f.boxes, room = workspace(page), manage = button(room, 'Manage accounts')
  const entry = button(room, 'Replies received'), panel = room.getByRole('region', { name: 'Reply Tracker', exact: true })
  const enable = button(panel, 'Enable reply checks'), check = button(panel, 'Check replies now'), cards = panel.getByRole('article')
  const empty = panel.getByText('No new replies to review', { exact: true }), checked = panel.getByText(/^Last check:/).locator('time')
  const reader = page.getByRole('dialog', { name: 'Message', exact: true }), menu = page.getByRole('dialog', { name: 'Mail accounts' })
  const title = 'Confirm north gallery proof', thread = 'thread-reply-tracker-proof', firstId = 'reply-tracker-answer-1'
  const card = panel.getByRole('article', { name: title, exact: true }), due = '2026-12-09', reminderTime = '09:25'
  const at = minute => Date.UTC(2026, 11, 1, 4, minute)
  const tasks = () => page.evaluate(() => JSON.parse(localStorage.getItem('selfsync-tasks')).state.tasks)
  const task = async () => (await tasks()).find(t => t.title === title)
  const taskDetails = ({ id, dueDate, status, completed, reminders, mailFollowUp: { reminderId, source } }) => ({
    id, dueDate, status, completed, reminders, reminderId, link: [source.accountId, source.threadId, source.messageId],
  })
  const lookup = read => [read.owner, read.endpoint, read.format, read.fields]
  const expectedThread = ['a', `threads/${thread}`, 'metadata', replyMetadata]

  function deliver(box, id, subject, minute, labels, extra = {}) {
    const sent = labels.includes('SENT'), contact = 'North Gallery <proofs@northgallery.example.test>'
    return box.add(id, subject, labels, `Private ${box.name} text for ${id}.`, 'text/plain', {
      threadId: thread, date: at(minute), from: sent ? box.email : contact, to: sent ? contact : box.email, ...extra,
    })
  }
  async function enterReplies() {
    if (!await panel.isVisible()) await entry.click()
    await panel.waitFor()
  }
  async function expectCards(found) {
    await (found ? card : empty).waitFor()
    assert.equal(await cards.count(), Number(found), 'Only the waiting, linked task can have a new reply')
    if (found) assert.equal(await card.getByText('1 reply', { exact: true }).count(), 1, 'Count only the new human reply')
  }
  async function beginCheck(control = check) {
    const start = f.reads.length
    await holdMessageReads(page, [`${thread}/metadata`], gmail + 'threads/')
    await control.click()
    await page.waitForFunction(() => window.__latePostroom.gates.length === 1)
    await button(panel, 'Cancel check').waitFor()
    return start
  }
  function expectThread(start) {
    assert.deepEqual(f.reads.slice(start).map(lookup), [expectedThread], 'Check only the linked waiting thread, not the mailbox or MIME')
  }
  async function scan(found, control) {
    const start = await beginCheck(control)
    await releaseMessageReads(page, 1)
    await check.waitFor(); await expectCards(found)
    expectThread(start)
    assert.equal(f.writes.length, 0, 'Checking for replies must not write to Gmail')
  }

  try {
    // Same Gmail IDs in B, plus linked-but-closed, reply-lane, and unlinked waiting controls.
    const sent = deliver(a, 'reply-tracker-sent', 'North gallery proof', -5, ['SENT'])
    const old = deliver(a, 'reply-tracker-old', 'Re: North gallery draft', -10, ['INBOX', 'UNREAD'])
    const decoys = [
      ['a', 'closed', 'Filed gallery proof', 'completed', 'waiting'],
      ['a', 'my-turn', 'Send the gallery my notes', 'inbox', 'reply'],
      ['a', 'unlinked', 'Ask about the south gallery', 'inbox', 'waiting'],
      ['b', 'birch', 'Confirm birch archive proofs', 'inbox', 'waiting'],
    ].map(([owner, key, title, status, lane], position) => {
      let source
      if (key !== 'unlinked') {
        const box = f.boxes[owner], threadId = owner === 'b' ? thread : `${thread}-${key}`
        const id = owner === 'b' ? sent.id : `reply-tracker-${key}`
        deliver(box, id, `${title} request`, -5, ['SENT'], { threadId })
        deliver(box, owner === 'b' ? firstId : `${id}-answer`, `${title} answer`, 2, ['INBOX', 'UNREAD'], { threadId })
        source = { accountId: `synthetic-sub-${owner}`, threadId, messageId: id }
      }
      const createdAt = new Date(at(-2)).toISOString()
      return { id: `reply-task-${key}`, title, status, completed: status === 'completed', dueDate: due, createdAt, updatedAt: createdAt,
        category: 'personal', priority: 'medium', recurring: 'none', position, completedDates: [], reminders: [], sessions: [], dependencies: [],
        mailFollowUp: { lane, source } }
    })
    await context.addInitScript(({ origin, decoys }) => {
      if (location.origin === origin && !localStorage.getItem('selfsync-tasks')) {
        localStorage.setItem('selfsync-tasks', JSON.stringify({ version: 0, state: { tasks: decoys } }))
      }
    }, { origin, decoys })
    await page.clock.setFixedTime(at(0))
    await page.goto(origin + '/mail/', { waitUntil: 'domcontentloaded' })
    f.nextGrant = 'a'; await button(room, 'Connect Gmail').click()
    await room.getByRole('navigation', { name: 'Mail folders' }).waitFor()
    await chooseFolder(page, 'Sent'); await readRow(page, sent.title).click()
    await button(reader, 'Follow up').click()
    await reader.getByLabel('Task title', { exact: true }).fill(title)
    assert.equal(await reader.getByLabel('Today’s mail list').inputValue(), 'waiting', 'An externally sent letter starts in the waiting lane')
    await reader.getByLabel('Due date', { exact: true }).fill(due)
    await reader.getByLabel('Reminder time (optional)', { exact: true }).fill(reminderTime)
    await reader.getByLabel('Keep a conversation link on this device').check()
    await button(reader, 'Save follow-up task').click(); await reader.getByRole('link', { name: 'View follow-up', exact: true }).waitFor()
    const original = await task()
    assert.deepEqual(original.mailFollowUp.source, { accountId: 'synthetic-sub-a', threadId: thread, messageId: sent.id })
    assert.equal(original.dueDate, due); assert.equal(original.reminders.length, 1)
    assert.equal(original.mailFollowUp.reminderId, original.reminders[0].id)
    assert.equal(original.reminders[0].remindAt, `${due}T03:25:00.000Z`)
    await button(reader, 'Close').click()

    await entry.scrollIntoViewIfNeeded()
    const bounds = await entry.boundingBox(), beforeConsent = f.reads.length
    assert.ok(bounds && bounds.height >= 44 && bounds.x >= -1 && bounds.x + bounds.width <= page.viewportSize().width + 1, 'The Replies received button must fit at 320px')
    await entry.click(); await enable.waitFor(); await noOverflow(page)
    assert.equal(f.reads.length, beforeConsent, 'Entering the tracker before consent must not read Gmail')
    await dock(page).getByRole('link', { name: 'Today', exact: true }).click()
    const today = page.getByRole('region', { name: 'Today’s mail', exact: true })
    const shortcut = today.getByRole('link', { name: 'Review new replies', exact: true })
    await shortcut.waitFor()
    assert.equal(await today.getByText(title, { exact: true }).count(), 0, 'The linked task is not due today')
    assert.equal(await shortcut.getAttribute('href'), '/mail/?view=replies')
    assert.equal(f.reads.length, beforeConsent, 'Today must not check Gmail')
    await shortcut.click(); await enable.waitFor()
    assert.equal(await entry.getAttribute('aria-pressed'), 'true', 'Today opens the Reply Tracker section')
    assert.equal(f.reads.length, beforeConsent, 'Opening the tracker from Today must also be read-free before consent')

    deliver(a, 'reply-tracker-own-alias', 'Re: North gallery proof from my alias', 2, ['SENT'], { from: 'Gallery volunteer <alias@example.test>' })
    const dsn = deliver(a, 'reply-tracker-dsn', 'Delivery status for north gallery proof', 3, ['INBOX', 'UNREAD'], { headers: { 'Auto-Submitted': 'auto-generated' } })
    const away = deliver(a, 'reply-tracker-away', 'North gallery office hours', 4, ['INBOX', 'UNREAD'], { headers: { 'Auto-Submitted': 'auto-replied' } })
    await page.clock.setFixedTime(at(10))
    f.replyScanOwner = 'a'; await scan(false, enable)

    // The latest Gmail message is automated, so only the earlier human reply may open.
    const first = deliver(a, firstId, 'Re: North gallery proof confirmed', 12, ['INBOX'])
    const laterAuto = deliver(a, 'reply-tracker-later-away', 'North gallery is now closed', 13, ['INBOX', 'UNREAD'], { headers: { 'Auto-Submitted': 'auto-replied' } })
    await page.clock.setFixedTime(at(15)); await scan(true)
    const openStart = f.reads.length
    await button(card, 'Open reply').click()
    await reader.getByRole('heading', { name: first.title, exact: true }).waitFor()
    await reader.getByText(first.content, { exact: true }).waitFor()
    await reader.locator('.post-dialog-cap').getByText(a.email, { exact: true }).waitFor()
    assert.deepEqual(f.reads.slice(openStart).map(r => [r.owner, r.endpoint, r.format]), [['a', `messages/${first.id}`, 'full']], 'Open exactly the detected reply in its account, not the newest thread message')
    await button(reader, 'Close').click()
    await card.getByText('Review follow-up', { exact: true }).click()
    await button(card, 'Keep waiting').click(); await expectCards(false)
    const kept = await task()
    assert.deepEqual(taskDetails(kept), taskDetails(original), 'Keep waiting must not edit date, alarm, state, or linked message')
    assert.equal(kept.mailFollowUp.lane, 'waiting')
    assert.deepEqual(kept.mailFollowUp.source.reviewedReply, { id: first.id, date: first.date })
    await scan(false)

    const reloadStart = f.reads.length
    f.replyScanOwner = null
    await page.reload({ waitUntil: 'domcontentloaded' }); await button(room, 'Connect Gmail').waitFor()
    assert.equal(f.reads.length, reloadStart); assert.deepEqual(f.grants, ['a'], 'Stored reply consent cannot restore Gmail access')
    await manage.click()
    const reconnect = button(menu, `Reconnect ${a.email}`)
    f.nextGrant = 'b'; await reconnect.click(); await menu.getByRole('alert').waitFor()
    assert.equal(f.reads.length, reloadStart, 'A wrong-account grant must not activate reply checks')
    f.replyScanOwner = 'a'; f.nextGrant = 'a'; await reconnect.click()
    await enterReplies(); await checked.waitFor(); await expectCards(false)
    assert.ok(f.reads.slice(reloadStart).some(r => r.reply), 'Reconnection must recheck, not just hide the previous reply')
    assert.deepEqual(await task(), kept, 'Keep waiting must survive reload and reconnect')

    f.replyScanOwner = null; await manage.click(); f.nextGrant = 'b'; await button(menu, 'Add Gmail account').click()
    await manage.getByText(b.email, { exact: true }).waitFor()
    await enterReplies(); await enable.waitFor()
    assert.equal(await cards.count() + await check.count(), 0, 'An account with its own eligible thread cannot scan without its own consent')
    f.replyScanOwner = 'a'; await switchTo(page, a); await enterReplies(); await checked.waitFor(); await expectCards(false)

    const second = deliver(a, 'reply-tracker-answer-2', 'Re: North gallery final date confirmed', 18, ['INBOX', 'UNREAD'])
    await page.clock.setFixedTime(at(20))
    const raceStart = await beginCheck(); expectThread(raceStart)
    const beforeRace = await tasks()
    await watchMailbox(page, b.email, [title, second.title, second.content], '.post-identity')
    f.replyScanOwner = null; await switchTo(page, b); await enterReplies(); await enable.waitFor()
    await releaseMessageReads(page, 1); await assertNoMailboxLeak(page)
    assert.equal(await cards.count(), 0, 'A response arriving after a switch must not enter B')
    assert.deepEqual(await tasks(), beforeRace, 'A stale check must not change any saved follow-ups')

    const resumeStart = f.reads.length
    f.replyScanOwner = 'a'; await switchTo(page, a); await enterReplies(); await checked.waitFor(); await expectCards(true)
    assert.ok(f.reads.slice(resumeStart).some(r => r.reply), 'A fresh activation must check again before showing the new reply')
    assert.equal(await card.locator('time').first().getAttribute('datetime'), new Date(second.date).toISOString())
    await card.getByText('Review follow-up', { exact: true }).click()
    const finish = page.getByRole('dialog', { name: 'Finish this follow-up?', exact: true })
    await button(card, 'Finish follow-up').click(); await finish.waitFor(); await noOverflow(page)
    await button(finish, 'Cancel').click(); await finish.waitFor({ state: 'hidden' })
    assert.deepEqual(await task(), kept, 'Canceling finish must leave the waiting task unchanged')
    await button(card, 'My reply is due').click(); await card.waitFor({ state: 'hidden' })
    const changed = await task()
    assert.equal(changed.mailFollowUp.lane, 'reply')
    assert.deepEqual(taskDetails(changed), taskDetails(original), 'Changing lane must retain date, alarm, state, and linked message')
    assert.deepEqual(changed.mailFollowUp.source.reviewedReply, { id: second.id, date: second.date })
    await panel.getByText('No linked follow-ups yet', { exact: true }).waitFor()
    assert.ok(await check.isDisabled(), 'The reply lane should no longer be eligible for checks')
    assert.ok(f.reads.filter(r => r.reply).every(r => r.owner === 'a' && r.endpoint === `threads/${thread}`), 'All tracker reads belong to the opted-in linked thread')
    assert.ok([old, dsn, away, laterAuto, second, b.messages.get(firstId)].every(row => row.labels.includes('UNREAD')), 'Scanning must not change read status in either mailbox')
    assert.deepEqual(f.writes, [], 'Scanning and local review must never write to Gmail')
    assert.deepEqual(f.errors, [], 'Unexpected browser, fixture or network activity')
    console.log('PASS: Reply Tracker, Today entry at 320px, per-account opt-in, exact human reply, persistent Keep waiting, later reply and lane change, stale/wrong-account isolation; no Gmail writes')
  } catch (err) {
    const alerts = await page.getByRole('alert').allTextContents().catch(() => [])
    throw new Error(`Reply Tracker at 320px: ${[...f.errors, ...alerts, err.message].join('\n')}`, { cause: err })
  } finally { await context.close() }
}

async function checkProfile(browser, origin, width, height, language, theme) {
  const { context, page, f } = await open(browser, origin, width, height, language, theme)
  const bn = language === 'bn', room = workspace(page)
  let configured
  try {
    await page.goto(origin + '/mail/', { waitUntil: 'domcontentloaded' })
    const connect = button(room, bn ? 'Gmail যুক্ত করুন' : 'Connect Gmail')
    const unavailable = room.getByRole('status').filter({ hasText: /Gmail is not configured in this build/i })
    await connect.and(page.locator(':enabled')).or(unavailable).first().waitFor()
    assert.equal(f.gisLoads + f.grants.length + f.reads.length + f.writes.length, 0, 'Opening Postroom must never contact Google')
    configured = await connect.isEnabled()
    if (configured) {
      f.nextGrant = 'a'; await connect.click()
      await readRow(page, f.boxes.a.subject, bn).waitFor()
      assert.equal(f.gisLoads, 1); assert.deepEqual(f.grants, ['a'])
      assert.ok(f.reads.every(r => r.format !== 'full'), 'Listing mail must not fetch bodies')
    } else {
      await unavailable.waitFor()
      assert.equal(await workbar(page).count(), 0, 'Disconnected Postroom does not expose mailbox write actions')
      await button(room, bn ? 'অ্যাকাউন্ট পরিচালনা' : 'Manage accounts').press('Enter')
      const dialog = page.getByRole('dialog', { name: bn ? 'মেইল অ্যাকাউন্ট' : 'Mail accounts' })
      await dialog.waitFor(); assert.ok(await button(dialog, bn ? 'Gmail অ্যাকাউন্ট যোগ করুন' : 'Add Gmail account').isDisabled())
      await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' })
    }
    await checkLayout(page, language, theme, configured ? readRow(page, lateSubject, bn) : null)
    if (configured && process.argv.includes('--screenshots') && ((width === 390 && theme === 'dark') || (width === 1366 && bn && theme === 'light'))) {
      const file = `android/app/build/reports/postroom/mailbox-${width}-${language}-${theme}.png`
      await page.mouse.move(width - 2, 2)
      await page.emulateMedia({reducedMotion: 'no-preference'})
      await page.locator('main.shell-content').evaluate(async el => { el.scrollTop = 0; await document.fonts.ready; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))) })
      await page.screenshot({ path: path.resolve(__dirname, '..', file), animations: 'disabled' })
      await page.emulateMedia({reducedMotion:'reduce'})
      console.log(`Screenshot: ${file}`)
    }
    if (configured && width === 390 && !bn && theme === 'dark') { await journey(page, f); await jobJourney(page, f) }
    else if (configured && (width === 320 || width === 1366)) {
      await readLetter(page, f.boxes.a, { bn }); await button(room, bn ? 'চাকরির আবেদন' : 'Job applications').click()
      await button(room, bn ? 'আবেদন ট্র্যাকিং চালু করুন' : 'Enable job tracking').waitFor(); await noOverflow(page)
      assert.equal(f.reads.filter(r => r.job).length, 0, 'Visiting Job Applications without opt-in must be read-free')
    }
  } catch (err) {
    const alerts = await page.getByRole('alert').allTextContents().catch(() => [])
    throw new Error(`${language}/${theme} ${width}px: ${[...f.errors, ...alerts, err.message].join('\n')}`, { cause: err })
  } finally { await context.close() }
  assert.deepEqual(f.errors, [], 'Unexpected browser, fixture or network activity')
  return configured
}

async function main() {
  const server = await serveExport(), origin = `http://127.0.0.1:${server.address().port}`
  let browser, webAvailable
  try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.SELFSYNC_CHROMIUM_PATH || undefined,
      proxy: { server: origin, bypass: '127.0.0.1' },
      args: ['--disable-background-networking', '--disable-quic', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'],
    })
    console.log(`Chromium ${browser.version()} | production out/ | synthetic Google endpoints only; external network blocked`)
    for (const [width, height] of [[390, 844], [320, 640], [1024, 768], [1366, 900]]) {
      for (const [language, theme] of [['en', 'dark'], ['bn', 'light'], ['en', 'light'], ['bn', 'dark']]) {
        const configured = await checkProfile(browser, origin, width, height, language, theme)
        if (webAvailable === undefined) webAvailable = configured
        else assert.equal(configured, webAvailable, 'Web client availability changed with viewport, language or theme')
      }
      console.log(`PASS: ${width}x${height} ${webAvailable ? 'connected' : 'offline'}, English/Bengali in light/dark`)
    }
    if (webAvailable) await replyJourney(browser, origin)
    else {
      const reason = 'Connected journeys not run: this production export has no Web client. Set NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID to android/gmail-registration.json web.clientId before npm run build.'
      if (process.argv.includes('--require-connected')) throw new Error(reason)
      console.log('SKIP:', reason)
    }
  } finally {
    if (browser) await browser.close()
    await new Promise(resolve => server.close(resolve))
  }
}

main().catch(err => { console.error(err); process.exitCode = 1 })
