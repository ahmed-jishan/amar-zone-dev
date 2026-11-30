'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
require('./register.cjs')

// Exercise the real auth/session and transport. Only GIS, userinfo, and Gmail's HTTP service are fictional.
globalThis.fetch = async () => assert.fail('Unstubbed fetch')
const client = '100000000001-mailboxtest.apps.googleusercontent.com'
process.env.NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID = client
process.env.NEXT_PUBLIC_GOOGLE_ANDROID_CLIENT_ID = ''
test.mock.method(require('@/lib/sync/googleProject.cjs'), 'clientId', (value, platform) => platform === 'web' && value === client ? client : '')
const { gmailAuth: auth, GMAIL_BASE } = require('@/lib/mail/gmailAuth')
const { gmailRequest, GmailRequestError } = require('@/lib/mail/gmailRequest')
const { listMailbox, openLinkedMail, openMail, changeMail, isCurrentMailDetail, originalMailUrl } = require('@/lib/mail/mailbox')
const json = (data, status = 200) => Response.json(data, { status })
const field = (name, value) => ({ name, value })
const b64 = text => Buffer.from(text, 'utf8').toString('base64url')
const textPart = text => ({ mimeType: 'text/plain', body: { size: Buffer.byteLength(text), data: b64(text) } })
const message = (id = 'm1', extra) => ({ id, threadId: 'thread-1', historyId: '37', labelIds: ['UNREAD', 'INBOX'],
  internalDate: '1712345678000', snippet: 'Gmail preview', payload: { ...textPart('Private message'), headers: [field('From', 'A <a@example.test>'),
    field('To', 'b@example.test'), field('Subject', 'Subject')] }, ...extra })
function deferred() {
  let resolve
  const promise = new Promise(r => { resolve = r })
  return { promise, resolve }
}

async function fixture(t) {
  let owner = 'a'
  const f = { calls: [], handle: () => assert.fail('Unstubbed Gmail endpoint') }
  globalThis.window = { google: { accounts: { oauth2: { initTokenClient(options) {
    assert.equal(options.client_id, client); assert.equal(options.scope, 'openid email https://www.googleapis.com/auth/gmail.modify')
    assert.equal(options.include_granted_scopes, false)
    return { requestAccessToken: () => options.callback({ access_token: `synthetic-${owner}`, expires_in: 3600, scope: options.scope }) }
  } } } } }
  t.mock.method(globalThis, 'fetch', async (input, init = {}) => {
    const url = new URL(input), match = /^Bearer synthetic-([ab])$/.exec(new Headers(init.headers).get('Authorization'))
    assert.ok(match, 'every Google request must have a fixture credential')
    const who = match[1], email = `${who}@example.test`
    if (url.href === 'https://www.googleapis.com/oauth2/v3/userinfo') return json({ sub: `sub-${who}`, email, email_verified: true })
    if (url.href === `${GMAIL_BASE}/profile?fields=emailAddress`) return json({ emailAddress: email })
    assert.equal(url.origin, 'https://gmail.googleapis.com'); assert.ok(url.href.startsWith(`${GMAIL_BASE}/`))
    assert.equal(init.cache, 'no-store'); assert.equal(init.redirect, 'error'); assert.equal(init.credentials, 'omit')
    const req = { path: url.pathname.slice(new URL(GMAIL_BASE).pathname.length), params: url.searchParams, who, method: init.method, body: init.body, signal: init.signal }
    f.calls.push(req)
    return f.handle(req)
  })
  f.connect = async who => { owner = who; return auth.connect() }
  f.a = await f.connect('a')
  t.after(() => { for (const { account } of auth.snapshot().accounts) auth.disconnect(account.id); delete globalThis.window })
  return f
}

test('mailbox: one ordered page of metadata, bounded concurrency, opaque cursor, skipped moved/deleted IDs, no message bodies', async t => {
  const f = await fixture(t), ids = Array.from({ length: 25 }, (_, i) => `m${i}`), query = 'from:a@example.test {subject:one subject:two} & invoice'
  const cursor = 'opaque+/=token', headers = [field('from', 'Sender'), field('to', 'Recipient'), field('subject', '=?UTF-8?Q?Hello_=E0=A6=AC?=')]
  let inflight = 0, peak = 0
  f.handle = async r => {
    assert.equal(r.who, 'a'); assert.equal(r.method, 'GET'); assert.equal(r.body, undefined)
    if (r.path === '/messages') {
      assert.deepEqual(r.params.getAll('labelIds'), ['INBOX', 'UNREAD']); assert.equal(r.params.get('q'), query)
      assert.equal(r.params.get('includeSpamTrash'), 'false'); assert.equal(r.params.get('maxResults'), '25')
      assert.equal(r.params.get('fields'), 'messages(id),nextPageToken')
      if (r.params.has('pageToken')) { assert.equal(r.params.get('pageToken'), cursor); return json({}) }
      return json({ messages: ids.map(id => ({ id })), nextPageToken: cursor })
    }
    const id = r.path.split('/').pop()
    assert.equal(r.params.get('format'), 'metadata'); assert.doesNotMatch(r.params.get('fields'), /body|parts|raw|data|attachment/i)
    assert.deepEqual(r.params.getAll('metadataHeaders'), ['From', 'To', 'Subject', 'Date'])
    peak = Math.max(peak, ++inflight); await new Promise(setImmediate); inflight--
    if (id === 'm5') return json({}, 404)
    return json(message(id, { labelIds: id === 'm6' ? ['INBOX'] : id === 'm7' ? ['UNREAD', 'SPAM'] : ['INBOX', 'UNREAD'], payload: { headers } }))
  }
  const opts = { folder: 'inbox', unreadOnly: true, query }, page = await listMailbox(f.a, opts)
  assert.deepEqual(page.rows.map(row => row.id), ids.filter(id => !['m5', 'm6', 'm7'].includes(id)))
  assert.ok(peak > 1 && peak <= 4); assert.equal(page.nextPageToken, cursor); assert.equal(f.calls.length, 26)
  assert.deepEqual(page.rows[0], { id: 'm0', threadId: 'thread-1', from: 'Sender', to: 'Recipient', subject: 'Hello \u09ac',
    snippet: 'Gmail preview', date: 1712345678000, labelIds: ['INBOX', 'UNREAD'], historyId: '37' })
  assert.deepEqual(await listMailbox(f.a, { ...opts, pageToken: cursor }), { rows: [], nextPageToken: null })
})

test('mailbox: folder filters survive search expressions and changed Gmail labels, including archive/spam/trash', async t => {
  const f = await fixture(t), all = { a: [], i: ['INBOX'], s: ['SENT'], star: ['STARRED'], d: ['DRAFT'], x: ['SPAM', 'STARRED'], t: ['TRASH'] }
  for (const [folder, expected] of Object.entries({ inbox: ['i'], all:['a','i','s','star'], starred: ['star'], sent: ['s'], archive: ['a', 'star'], spam: ['x'], trash: ['t'] })) {
    f.handle = ({ path, params }) => {
      if (path === '/messages') {
        assert.equal(params.get('includeSpamTrash'), String(folder === 'spam' || folder === 'trash'))
        if (folder === 'all') { assert.deepEqual(params.getAll('labelIds'), []); assert.ok(params.get('q').startsWith('-in:drafts ')); assert.ok(!params.get('q').includes('-in:inbox')) }
        else if (folder !== 'archive') assert.deepEqual(params.getAll('labelIds'), [folder.toUpperCase()])
        else { for (const op of ['inbox', 'sent', 'drafts', 'spam', 'trash']) assert.ok(params.get('q').includes(`-in:${op}`)) }
        assert.ok(params.get('q').includes('in:anywhere OR from:x@example.test'))
        return json({ messages: Object.keys(all).map(id => ({ id })) })
      }
      const id = path.split('/').pop()
      return json(message(id, { labelIds: all[id], internalDate: 'bad', payload: { headers: [field('Date', 'bad date')] } }))
    }
    const page = await listMailbox(f.a, { folder, query: 'in:anywhere OR from:x@example.test' })
    assert.deepEqual(page.rows.map(r => r.id), expected, folder); assert.equal(page.rows[0].date, null)
  }
})

test('mailbox: invalid/oversized pages, mismatched IDs and looping cursors never produce more requests or guessed rows', async t => {
  const f = await fixture(t)
  for (const bad of [null, [], { messages: {} }, { messages: [{ id: '../a' }] }, { messages: Array(26).fill({ id: 'm' }) }, { nextPageToken: 42 }, { nextPageToken: 'same' }]) {
    const before = f.calls.length; f.handle = () => json(bad)
    await assert.rejects(listMailbox(f.a, { folder: 'inbox', pageToken: 'same' })); assert.equal(f.calls.length, before + 1)
  }
  for (const opts of [{ folder: 'constructor' }, { folder: 'inbox', pageToken: '\n' }, { folder: 'inbox', query: 'q'.repeat(2049) }]) {
    const before = f.calls.length; await assert.rejects(listMailbox(f.a, opts)); assert.equal(f.calls.length, before)
  }
  f.handle = r => r.path === '/messages' ? json({ messages: [{ id: 'm' }] }) : json(message('different'))
  await assert.rejects(listMailbox(f.a, { folder: 'inbox' }), /different message/)
  await assert.rejects(openMail(f.a, 'm1'), /different message/)
})

test('linked conversation: only the owning mailbox can resolve the latest non-draft; only that body is read', async t => {
  const f = await fixture(t), source = {accountId:f.a.id, messageId:'original', threadId:'thread-1'}
  const b = await f.connect('b')
  await assert.rejects(openLinkedMail(b,source),/this mailbox/); assert.equal(f.calls.length,0)
  assert.equal(auth.switchAccount(f.a.id),true)
  const row = (id,internalDate,labelIds) => ({id,threadId:source.threadId,internalDate,labelIds})
  f.handle = ({path,params}) => {
    if (path === '/threads/thread-1') {
      assert.equal(params.get('format'),'metadata'); assert.doesNotMatch(params.get('fields'),/body|snippet|headers|parts/)
      return json({id:'thread-1',messages:[row('draft','9',['DRAFT']),row('reply','8',undefined),row('original','-2',['SENT'])]})
    }
    assert.equal(path,'/messages/reply'); assert.equal(params.get('format'),'full'); return json(message('reply'))
  }
  assert.equal((await openLinkedMail(f.a,source)).id,'reply'); assert.ok(f.calls.every(r => r.who === 'a' && r.method === 'GET'))
  f.handle = () => json({id:'different',messages:[]})
  await assert.rejects(openLinkedMail(f.a,source),/verify/)
  f.handle = () => json({id:'thread-1',messages:[row('draft','9',['DRAFT'])]})
  await assert.rejects(openLinkedMail(f.a,source),{status:404})
  const before=f.calls.length
  await assert.rejects(openLinkedMail(f.a,{...source,threadId:'../another'})); assert.equal(f.calls.length,before)
})

test('mailbox: nested MIME prefers plain UTF-8, decodes folded B/Q headers, never loads HTML, tracking or file contents', async t => {
  const f = await fixture(t), tracker = '<img src="https://tracker.invalid/open">', plain = '\u09ac\u09be\u0982\u09b2\u09be \ud83d\udcec'
  const root = { mimeType: 'multipart/mixed', headers: [field('From', '=?ISO-8859-1?Q?Andr=E9?= <a@example.test>'),
    field('Cc', 'c@example.test'), field('Reply-To', 'reply@example.test'), field('References', '<prev@example.test>'),
    field('Message-Id', '<message@example.test>'), field('Subject', `=?UTF-8?B?${Buffer.from(plain).toString('base64')}?=\r\n =?utf-8?Q?_test?=`),
    field('Date', 'Sun, 05 May 2024 12:00:00 +0000')], parts: [
      { mimeType: 'multipart/related', parts: [{ mimeType: 'multipart/alternative', parts: [{ mimeType: 'text/html', body: { data: b64(tracker) } }, textPart(plain)] },
        { mimeType: 'image/png', filename: 'logo.png', body: { size: 80, attachmentId: 'remote-file' } }] },
      textPart('Second paragraph'), { ...textPart('file contents, not the message'), filename: '=?utf-8?Q?caf=C3=A9.txt?=' },
      { mimeType: 'message/rfc822', filename: 'forward.eml', body: { size: 905 }, parts: [textPart('another private message')] },
    ] }
  f.handle = ({ path, method, params }) => {
    assert.equal(path, '/messages/m1'); assert.equal(method, 'GET'); assert.equal(params.get('format'), 'full')
    return json(message('m1', { payload: root, internalDate: 'bad' }))
  }
  const detail = await openMail(f.a, 'm1')
  assert.equal(detail.body, `${plain}\nSecond paragraph`); assert.equal(detail.truncated, false); assert.equal(detail.subject, `${plain} test`)
  assert.equal(detail.date, Date.UTC(2024, 4, 5, 12)); assert.equal(detail.from, 'Andr\u00e9 <a@example.test>')
  assert.deepEqual([detail.cc, detail.replyTo, detail.messageId, detail.references], ['c@example.test', 'reply@example.test', '<message@example.test>', '<prev@example.test>'])
  assert.deepEqual(detail.attachments, [{ name: 'logo.png', size: 80, mimeType: 'image/png' },
    { name: 'caf\u00e9.txt', size: Buffer.byteLength('file contents, not the message'), mimeType: 'text/plain' }, { name: 'forward.eml', size: 905, mimeType: 'message/rfc822' }])
  assert.ok(detail.labelIds.includes('UNREAD')); assert.equal(f.calls.length, 1); assert.ok(Object.isFrozen(detail))
  assert.equal(isCurrentMailDetail(f.a, detail), true); assert.equal(isCurrentMailDetail(f.a, { ...detail }), false)
})

test('mailbox: image-only, missing bytes, unsafe encodings and intentional empty text are distinct; no snippet masquerades as body', async t => {
  const f = await fixture(t)
  for (const [payload, truncated] of [[textPart(''), false], [textPart(' \t\r\n'), false], [{ mimeType: 'text/plain', body: { size: 0 } }, false],
    [{ mimeType: 'text/plain', body: {} }, true], [{ mimeType: 'text/plain', body: { data: '', size: 7 } }, true],
    [{ mimeType: 'text/plain', body: { size: 1, data: '_' } }, true], [{ mimeType: 'text/plain', body: { size: 1, data: '_w' } }, true],
    [{ mimeType: 'multipart/alternative', parts: [textPart(' '), { mimeType: 'text/html', body: { data: b64('<img src="cid:logo">') } }] }, true],
    [{ mimeType: 'text/html', body: { data: b64('<img src="https://tracker.invalid/open">') } }, true], [undefined, true]]) {
    f.handle = () => json(message('m1', { payload })); const detail = await openMail(f.a, 'm1')
    assert.equal(detail.body, ''); assert.equal(detail.truncated, truncated); assert.equal(detail.snippet, 'Gmail preview')
  }
  assert.ok(f.calls.every(r => r.method === 'GET' && r.path === '/messages/m1'))
})

test('mailbox: HTML receipts recover blank plain alternatives as inert text, even beside a separate plain body part', async t => {
  const f = await fixture(t)
  const html = source => ({ ...textPart(source), mimeType: 'text/html' })
  const receipt = html('<!DOCTYPE html><head><title>hidden title</title><style>.x { display:block }</style></head><body><!--private comment-->'
    + '<p>Receipt &amp; &#x09ac; #12</p><div hidden>hidden preheader</div><div><a href="https://tracker.invalid/link" title="a > b">Order details</a></div>'
    + '<img src="https://tracker.invalid/pixel"><script>never_show()</script><iframe src="https://tracker.invalid/frame">private</iframe></body>')
  let payload = receipt
  f.handle = r => { assert.equal(r.path, '/messages/m1'); assert.equal(r.method, 'GET'); return json(message('m1', { payload })) }
  const view = await openMail(f.a, 'm1'); assert.equal(view.body, 'Receipt & \u09ac #12\nOrder details'); assert.equal(view.truncated, false)
  const alt = { mimeType: 'multipart/alternative', parts: [receipt, textPart('')] }
  payload = alt
  const recovered = await openMail(f.a, 'm1'); assert.equal(recovered.body, view.body); assert.equal(recovered.truncated, false)
  payload = { mimeType: 'multipart/mixed', parts: [{ ...alt, parts: [textPart('\t \r\n\u00a0'), receipt] }, textPart('Afterword')] }
  const mixed = await openMail(f.a, 'm1'); assert.equal(mixed.body, `${view.body}\nAfterword`); assert.equal(mixed.truncated, false)
  payload = { ...alt, parts: [receipt, textPart(' '), textPart('  Actual plain text  ')] }
  assert.equal((await openMail(f.a, 'm1')).body, '  Actual plain text  ')
  payload = { mimeType: 'multipart/mixed', parts: [receipt, textPart('Only this plain body')] }
  assert.equal((await openMail(f.a, 'm1')).body, 'Only this plain body')
  payload = { mimeType: 'multipart/mixed', parts: [textPart(' '), receipt] }
  assert.equal((await openMail(f.a, 'm1')).body, view.body)
  payload = html('<p>Readable before cutoff.</p><a title="unfinished > private-attribute')
  const limited = await openMail(f.a, 'm1'); assert.equal(limited.body, 'Readable before cutoff.'); assert.equal(limited.truncated, true)
  payload = html('<b>'.repeat(70) + 'beyond depth')
  const deep = await openMail(f.a, 'm1'); assert.equal(deep.body, ''); assert.equal(deep.truncated, true); assert.equal(f.calls.length, 8)
})

test('mailbox: only an unambiguous inline MIME leaf defaults to plain text; named files, embedded mail and related resources stay opaque', async t => {
  const f = await fixture(t), literal = 'Plain <b>words</b> &amp; https://example.test/', implicit = { body: textPart(literal).body }
  let payload = implicit
  f.handle = r => { assert.equal(r.path, '/messages/m1'); assert.equal(r.method, 'GET'); return json(message('m1', { payload })) }
  for (payload of [implicit, { ...implicit, mimeType: '', headers: [field('Content-Type', 'text/plain; charset=utf-8')] }, { mimeType: 'multipart/mixed', parts: [implicit] }]) {
    const detail = await openMail(f.a, 'm1'); assert.equal(detail.body, literal); assert.equal(detail.truncated, false)
  }
  const external = { size: 40, attachmentId: 'not-a-body' }
  for (payload of [{ ...implicit, filename: 'document.txt' }, { body: external }, { ...implicit, parts: [textPart('nested message')] },
    { ...implicit, headers: [field('Content-Type', ' ')] }, { body: textPart('binary\0data').body },
    { ...implicit, mimeType: 'text/html; name="file.html"' }, { mimeType: 'text/html', headers: [field('Content-Disposition', "inline; filename*0*=utf-8''name; filename*1=.html")], body: external },
    { mimeType: 'multipart/digest', parts: [implicit] }, { mimeType: 'message/rfc822', parts: [implicit] },
    { mimeType: 'multipart/alternative', parts: [textPart(' '), { mimeType: 'text/html', filename: 'file.html', body: external }] },
    { mimeType: 'multipart/related', parts: [{ mimeType: 'image/png', body: external }, { mimeType: 'text/html', body: external }] }]) {
    const detail = await openMail(f.a, 'm1'); assert.equal(detail.body, ''); assert.equal(detail.truncated, true)
  }
  assert.ok(f.calls.every(r => r.method === 'GET' && r.path === '/messages/m1'))
})

test('mailbox: conflicting MIME types or dispositions cannot turn a file into message text; invalid file sizes are not invented', async t => {
  const f = await fixture(t), fileBody = { size: 8, attachmentId: 'file' }
  for (const part of [{ mimeType: 'text/plain', body: fileBody, headers: [field('Content-Type', 'text/html')] },
    { mimeType: 'text/plain', body: fileBody, headers: [field('Content-Disposition', 'inline'), field('Content-Disposition', 'attachment')] },
    { mimeType: 'text/plain', body: fileBody, headers: [field('Content-Disposition', 'unknown-disposition')] },
    { mimeType: 'application/pdf', filename: 'file.pdf', body: { size: 2 ** 31 } }]) {
    f.handle = r => { assert.equal(r.path, '/messages/m1'); return json(message('m1', { payload: part })) }
    const detail = await openMail(f.a, 'm1'); assert.equal(detail.body, ''); assert.equal(detail.truncated, true)
    if (part.mimeType === 'application/pdf') assert.deepEqual(detail.attachments, [])
  }
})

test('mailbox: only bounded, unnamed text attachments at Gmail can supply the body', async t => {
  const f = await fixture(t), body = textPart('External text').body
  let part = { mimeType: 'text/plain', body: { attachmentId: 'safe-token_1', size: body.size } }
  f.handle = r => {
    if (r.path === '/messages/m1') return json(message('m1', { payload: part }))
    assert.equal(r.path, '/messages/m1/attachments/safe-token_1'); assert.equal(r.method, 'GET'); return json(body)
  }
  assert.equal((await openMail(f.a, 'm1')).body, 'External text')
  for (const extra of [{ filename: 'notes.txt' }, { headers: [field('Content-Disposition', 'attachment; filename="custom.txt"')] },
    { headers: [field('Content-Type', "text/plain; name*=utf-8''not%20body.txt")] }, { body: { size: body.size, attachmentId: '../bad' } },
    { body: { size: 2_000_000, attachmentId: 'too-big' } }, { body: { attachmentId: 'undeclared' } }]) {
    part = { mimeType: 'text/plain', body: { size: body.size, attachmentId: 'safe-token_1' }, ...extra }
    const detail = await openMail(f.a, 'm1'); assert.equal(detail.body, ''); assert.equal(detail.truncated, true)
  }
  assert.equal(f.calls.filter(c => c.path.includes('/attachments/')).length, 1)
})

test('mailbox: bounded bytes, depth and file metadata; oversized streaming full response falls back to headers only', async t => {
  const f = await fixture(t), cap = 96 * 1024
  let deep = textPart('Never visited')
  for (let i = 0; i < 25; i++) deep = { mimeType: 'multipart/mixed', parts: [deep] }
  const payload = { mimeType: 'multipart/mixed', parts: [textPart('x'.repeat(cap - 1) + '\ud83d\udcec' + 'y'.repeat(50)), deep,
    ...Array.from({ length: 180 }, () => ({ mimeType: 'application/pdf', filename: 'x'.repeat(500), body: { size: 5_000_000 } }))] }
  f.handle = () => json(message('m1', { payload })); const limited = await openMail(f.a, 'm1')
  assert.equal(limited.truncated, true); assert.equal(limited.body, 'x'.repeat(cap - 1)); assert.equal(limited.attachments.length, 32)
  assert.equal(limited.attachments[0].name.length, 200); assert.equal(limited.attachments[0].size, 5_000_000)
  f.handle = ({ params }) => params.get('format') === 'full' ? new Response(new Uint8Array(2 * 1024 * 1024 + 1))
    : json(message('m1', { payload: { headers: [field('Subject', 'Headers only')] } }))
  const fallback = await openMail(f.a, 'm1'); assert.equal(fallback.body, ''); assert.equal(fallback.subject, 'Headers only'); assert.equal(fallback.truncated, true)
  assert.equal(originalMailUrl(f.a, fallback), 'https://mail.google.com/mail/?authuser=a%40example.test#all/thread-1')
  assert.deepEqual(f.calls.map(r => r.params.get('format')), ['full', 'full', 'metadata'])
})

test('mailbox: original Gmail links bind to the verified active mailbox and opaque IDs, never a header, credential or stale detail', async t => {
  const f = await fixture(t), b = await f.connect('b'); auth.switchAccount(f.a.id)
  f.handle = () => json(message('m1', { threadId: '../from-message', payload: { headers: [field('To', b.email), field('From', 'elsewhere@example.test')] } }))
  const detail = await openMail(f.a, 'm1'), expected = 'https://mail.google.com/mail/?authuser=a%40example.test#all/m1'
  assert.equal(originalMailUrl(f.a, detail), expected); assert.equal(originalMailUrl(f.a, 'm1'), expected)
  for (const invalid of ['', '../m1', 'https://outside.invalid', 'm1?authuser=other', 'm'.repeat(201)]) assert.equal(originalMailUrl(f.a, invalid), null)
  assert.equal(originalMailUrl({ ...f.a, email: b.email }, 'm1'), null); assert.equal(originalMailUrl(f.a, { ...detail }), null)
  auth.switchAccount(b.id); assert.equal(originalMailUrl(f.a, 'm1'), null); assert.equal(originalMailUrl(b, detail), null)
  auth.switchAccount(f.a.id); assert.equal(originalMailUrl(f.a, detail), null); assert.equal(f.calls.length, 1)
})

test('mailbox: all eight actions check actual labels and preserve unrelated labels; untrash does not invent INBOX', async t => {
  const f = await fixture(t)
  const actions = { read: [[], ['UNREAD']], unread: [['UNREAD'], []], star: [['STARRED'], []], unstar: [[], ['STARRED']],
    archive: [[], ['INBOX']], inbox: [['INBOX'], []], untrash: [[], ['TRASH']], notSpam: [['INBOX'], ['SPAM']] }
  for (const [action, [add, remove]] of Object.entries(actions)) {
    const labels = new Set(['Label_personal', ...remove]), calls = []
    f.handle = ({ path, params, method, body }) => {
      calls.push(method)
      if (method === 'POST') {
        assert.equal(path, `/messages/m1/${action === 'untrash' ? 'untrash' : 'modify'}`)
        if (action !== 'untrash') assert.deepEqual(JSON.parse(body), { addLabelIds: add, removeLabelIds: remove }); else assert.equal(body, undefined)
        add.forEach(l => labels.add(l)); remove.forEach(l => labels.delete(l))
        return new Response(null, { status: 204 })
      }
      assert.equal(path, '/messages/m1'); assert.equal(params.get('format'), 'minimal'); assert.equal(params.get('fields'), 'id,labelIds')
      return json({ id: 'm1', labelIds: [...labels, 'Label_seen_after_write'] })
    }
    assert.deepEqual(await changeMail(f.a, 'm1', action), ['Label_personal', ...add, 'Label_seen_after_write']); assert.deepEqual(calls, ['POST', 'GET'])
  }
})

test('mailbox: missing, mismatched or unchanged verification labels never count as successful changes', async t => {
  const f = await fixture(t)
  for (const verification of [{ id: 'm1', labelIds: ['UNREAD'] }, { id: 'm1' }, { id: 'other', labelIds: [] }, { id: 'm1', labelIds: [null] }]) {
    f.handle = r => json(r.method === 'POST' ? { id: 'm1', labelIds: [] } : verification)
    await assert.rejects(changeMail(f.a, 'm1', 'read'), /labels|verify/)
  }
  f.handle = () => json({ id: 'other' }); const count = f.calls.length
  await assert.rejects(changeMail(f.a, 'm1', 'star'), /selected message/); assert.equal(f.calls.length, count + 1)
})

test('mailbox: unsupported routes, method overrides, destructive writes, bad IDs, cancellation and inactive accounts fail before dispatch', async t => {
  const f = await fixture(t), other = { id: 'sub-b', email: 'b@example.test' }
  for (const [path, method] of [['https://outside.invalid/messages', 'GET'], ['//outside.invalid/messages', 'GET'], ['/messages/../profile', 'GET'],
    ['/messages/%2e%2e/profile', 'GET'], ['/messages\\other', 'GET'], ['/messages#fragment', 'GET'], ['/messages?%24httpMethod=DELETE', 'GET'],
    ['/messages/m1', 'DELETE'], ['/messages/batchDelete', 'POST'], ['/messages/m1/trash', 'POST'], ['/drafts/a', 'DELETE'], ['/labels', 'POST'], ['/messages', 'constructor']]) {
    await assert.rejects(gmailRequest(f.a, path, { method }), /Unsupported Gmail/)
  }
  await assert.rejects(openMail(f.a, 'm1?format=raw')); await assert.rejects(changeMail(f.a, 'm1', 'trash')); await assert.rejects(changeMail(f.a, 'm1', '__proto__'))
  await assert.rejects(listMailbox(other, { folder: 'inbox' })); await assert.rejects(openMail(other, 'm1')); await assert.rejects(changeMail(other, 'm1', 'inbox'))
  const controller = new AbortController(); controller.abort()
  await assert.rejects(changeMail(f.a, 'm1', 'star', { signal: controller.signal }), { name: 'AbortError' }); assert.deepEqual(f.calls, [])
})

test('mailbox: emitted writes are never replayed on rate limit, broken acknowledgements, network loss or abort', async t => {
  const f = await fixture(t)
  for (const [method, path, respond, ambiguous] of [
    ['POST', '/messages/send', () => json({}, 503), true], ['POST', '/drafts', () => { throw new TypeError('simulated loss') }, true],
    ['PUT', '/drafts/r1', () => new Response('broken'), true], ['POST', '/drafts/send', () => json({}, 429), false],
    ['POST', '/drafts', () => json({}, 400), false],
  ]) {
    const count = f.calls.length; f.handle = respond
    await assert.rejects(gmailRequest(f.a, `${path}?fields=id`, { method, body: { synthetic: true } }), e => e instanceof GmailRequestError && e.ambiguous === ambiguous)
    assert.equal(f.calls.length, count + 1)
  }
  const controller = new AbortController(); f.handle = () => { controller.abort(); return json({ id: 'accepted' }) }
  await assert.rejects(gmailRequest(f.a, '/messages/send', { method: 'POST', body: {}, signal: controller.signal }), e => e instanceof GmailRequestError && e.ambiguous)
  assert.equal(f.calls.filter(r => r.path === '/messages/send').length, 2)
})

test('mailbox: a switch away and back while metadata is pending stops the page before its next batch, even with the same token', async t => {
  const f = await fixture(t), b = await f.connect('b'); assert.ok(auth.switchAccount(f.a.id))
  const entered = deferred(), release = deferred()
  f.handle = async r => {
    if (r.path === '/messages') return json({ messages: Array.from({ length: 20 }, (_, i) => ({ id: `m${i}` })) })
    entered.resolve(); await release.promise; return json(message(r.path.split('/').pop()))
  }
  const page = listMailbox(f.a, { folder: 'inbox' }); await entered.promise
  const old = auth.signalFor(f.a); assert.ok(auth.switchAccount(b.id)); assert.ok(auth.switchAccount(f.a.id))
  assert.equal(old.aborted, true); release.resolve()
  await assert.rejects(page, { name: 'AbortError' }); assert.equal(f.calls.length, 5)
  assert.ok(f.calls.every(r => r.who === 'a')); assert.equal(auth.credential(f.a), 'synthetic-a')
})

test('mailbox: stale body data, write acknowledgements and reply seeds never cross activation boundaries', async t => {
  const f = await fixture(t), b = await f.connect('b'); auth.switchAccount(f.a.id)
  f.handle = () => json(message()); const detail = await openMail(f.a, 'm1'); assert.equal(isCurrentMailDetail(f.a, detail), true)
  const entered = deferred(), release = deferred()
  f.handle = () => new Response(new ReadableStream({ async pull(controller) {
    entered.resolve(); await release.promise; controller.enqueue(Buffer.from(JSON.stringify(message()))); controller.close()
  } }, { highWaterMark: 0 }))
  const pending = openMail(f.a, 'm1'); await entered.promise; auth.switchAccount(b.id)
  assert.equal(isCurrentMailDetail(b, detail), false); auth.switchAccount(f.a.id); release.resolve()
  await assert.rejects(pending, { name: 'AbortError' }); assert.equal(isCurrentMailDetail(f.a, detail), false)
  f.handle = () => { auth.switchAccount(b.id); auth.switchAccount(f.a.id); return json({ id: 'm1' }) }
  const before = f.calls.length
  await assert.rejects(changeMail(f.a, 'm1', 'archive'), e => e instanceof GmailRequestError && e.ambiguous)
  assert.equal(f.calls.length, before + 1); assert.equal(f.calls.at(-1).method, 'POST'); assert.equal(f.calls.at(-1).who, 'a')
})

test('mailbox: a stale 401 cannot invalidate B or a reactivated A; a current 401 invalidates only the matching grant', async t => {
  const f = await fixture(t), b = await f.connect('b'); auth.switchAccount(f.a.id)
  for (const switchBack of [false, true]) {
    f.handle = () => { auth.switchAccount(b.id); if (switchBack) auth.switchAccount(f.a.id); return json({}, 401) }
    await assert.rejects(openMail(f.a, 'm1')); assert.equal(auth.credential(switchBack ? f.a : b), `synthetic-${switchBack ? 'a' : 'b'}`)
    assert.ok(auth.switchAccount(f.a.id)); assert.equal(auth.credential(f.a), 'synthetic-a')
  }
  f.handle = () => json({}, 401); await assert.rejects(openMail(f.a, 'm1'), e => e instanceof GmailRequestError && e.status === 401 && !e.ambiguous)
  assert.equal(auth.current(), null)
  assert.equal(auth.switchAccount(f.a.id), false); assert.ok(auth.switchAccount(b.id)); assert.equal(auth.credential(b), 'synthetic-b')
})
