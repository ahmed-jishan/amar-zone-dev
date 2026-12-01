'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
require('./register.cjs')
const { GMAIL_BASE, gmailAuth } = require('@/lib/mail/gmailAuth')
const { GmailRequestError, GmailResponseTooLarge } = require('@/lib/mail/gmailRequest')
const { readReplyThread, InvalidReplyThread } = require('@/lib/mail/replyMetadata')

const A = Object.freeze({ id: 'account-a', email: 'ali.ce@gmail.com' })
const B = Object.freeze({ id: 'account-b', email: 'b.ob@team.example.test' })
const THREAD = 'linked-thread_123', NOW = 1796115070000
const FROM = 'Pat <pat@example.test>'
const header = (name, value) => ({ name, value })
const thread = (messages, id = THREAD) => ({ id, messages })
function mail(id, { at = NOW, from = FROM, headers = [], labels, ...overrides } = {}) {
  return { id, threadId: THREAD, internalDate: String(at), labelIds: labels, payload: { headers: [header('From', from), ...headers] }, ...overrides }
}
const result = (id, kind, date = NOW) => ({ id, date, kind })

function fixture(t) {
  let active = A, lease = new AbortController()
  const base = new URL(GMAIL_BASE), calls = []
  const f = { calls, handle: () => assert.fail('Unexpected Gmail request'), activate(account) {
    const old = lease; active = account; lease = new AbortController(); old.abort()
  } }
  t.mock.method(gmailAuth, 'credential', account => {
    if (!active || account.id !== active.id || account.email !== active.email) throw new Error('Inactive Gmail account.')
    return `synthetic-${active.id}`
  })
  t.mock.method(gmailAuth, 'signalFor', account => { gmailAuth.credential(account); return lease.signal })
  for (const method of ['getItem', 'setItem', 'removeItem', 'clear']) {
    const mock = t.mock.method(localStorage, method, () => assert.fail('Reply metadata transport must not access storage.'))
    t.after(() => assert.equal(mock.mock.callCount(), 0))
  }
  t.mock.method(globalThis, 'fetch', (input, init) => {
    const url = new URL(input)
    assert.equal(url.origin, base.origin)
    assert.ok(url.pathname.startsWith(`${base.pathname}/threads/`))
    const id = url.pathname.slice(base.pathname.length + '/threads/'.length)
    assert.match(id, /^[A-Za-z0-9_-]{1,200}$/)
    assert.deepEqual([...url.searchParams], [
      ['format', 'metadata'], ['fields', 'id,messages(id,threadId,internalDate,labelIds,payload(headers(name,value)))'],
      ...['From', 'Subject', 'Auto-Submitted', 'X-Autoreply', 'X-Autorespond', 'Precedence', 'Content-Type', 'Return-Path'].map(name => ['metadataHeaders', name]),
    ])
    assert.equal(init.method, 'GET'); assert.equal(init.body, undefined)
    assert.equal(init.credentials, 'omit'); assert.equal(init.cache, 'no-store'); assert.equal(init.redirect, 'error'); assert.equal(init.referrerPolicy, 'no-referrer')
    assert.deepEqual(init.headers, { Authorization: `Bearer synthetic-${active.id}` })
    const call = { id, owner: active.id, signal: init.signal }
    calls.push(call)
    return f.handle(call)
  })
  f.read = (account = A, signal = new AbortController().signal, id = THREAD) => readReplyThread(account, id, signal)
  f.respond = (...messages) => { f.handle = () => Response.json(thread(messages)) }
  return f
}

test('one account-scoped metadata GET returns only IDs, Gmail timestamps and directions, never a preview or body', async t => {
  const f = fixture(t), secret = 'PRIVATE https://tracker.invalid/open'
  const message = mail('shared-message', { from: A.email, headers: [header('Subject', secret), header('Date', 'Fri, 01 Jan 2099 00:00:00 GMT')], snippet: secret })
  message.payload.parts = [{ mimeType: 'text/plain', body: { attachmentId: 'private-attachment', data: Buffer.from('Auto-Submitted: auto-replied').toString('base64url') } }]
  message.payload.body = { data: Buffer.from(secret).toString('base64url') }
  f.respond(message)
  assert.deepEqual(await f.read(), [result(message.id, 'ignored')])
  f.activate(B)
  const replies = await f.read(B)
  assert.deepEqual(replies, [result(message.id, 'reply')])
  assert.doesNotMatch(JSON.stringify(replies), /PRIVATE|tracker|@|snippet|payload|attachment/)
  assert.deepEqual(f.calls.map(({ id, owner }) => [id, owner]), [[THREAD, A.id], [THREAD, B.id]])
})

test('only SENT establishes sent; removed rows are absent and later own From does not hide an earlier read reply', async t => {
  const f = fixture(t)
  f.respond(
    mail('own-late', { at: NOW + 5, from: A.email }),
    mail('z-first-tie', { at: NOW + 3, labels: ['INBOX', 'UNREAD'] }),
    mail('draft', { labels: ['SENT', 'DRAFT'], internalDate: null }),
    mail('send-as', { at: NOW, labels: ['SENT'], from: 'work@another.example.test' }),
    mail('a-second-tie', { at: NOW + 3, labels: ['INBOX'] }),
    mail('spam', { labels: ['SENT', 'SPAM'], payload: null }),
    mail('archived-reply', { at: NOW + 1, from: '"Pat, tag@name.invalid"\r\n <pat@example.test>' }),
    mail('trash', { labels: ['TRASH', 'SENT'] }),
    mail('sent-with-no-from', { at: NOW - 1, labels: ['SENT'], payload: { headers: [] } }),
    mail('not-sent-label', { at: NOW + 2, labels: ['sent'], from: A.email }),
  )
  assert.deepEqual(await f.read(), [result('sent-with-no-from', 'sent', NOW - 1), result('send-as', 'sent'), result('archived-reply', 'reply', NOW + 1),
    result('not-sent-label', 'ignored', NOW + 2), result('z-first-tie', 'reply', NOW + 3), result('a-second-tie', 'reply', NOW + 3), result('own-late', 'ignored', NOW + 5)])
  assert.equal(f.calls.length, 1)
  f.respond()
  assert.deepEqual(await f.read(), [])
})

test('consumer Gmail and Googlemail aliases are own From, but Workspace dots and plus tags stay distinct', async t => {
  const f = fixture(t)
  f.respond(mail('dot', { from: 'ALICE@GMAIL.COM' }), mail('tag', { from: 'Alice+archive@gmail.com' }),
    mail('both', { from: 'Name <A.L.I.C.E+manual@googlemail.com>' }), mail('subdomain', { from: 'alice@mx.gmail.com' }),
    mail('name-is-not-address', { from: '"ali.ce@gmail.com" <other@example.test>' }))
  assert.deepEqual(await f.read(), [result('dot', 'ignored'), result('tag', 'ignored'), result('both', 'ignored'), result('subdomain', 'reply'), result('name-is-not-address', 'reply')])
  f.activate(B)
  f.respond(mail('exact', { from: 'B.OB@TEAM.EXAMPLE.TEST' }), mail('tag', { from: 'b.ob+team@team.example.test' }),
    mail('dot', { from: 'bob@team.example.test' }), mail('gmail-user', { from: 'bob@gmail.com' }))
  assert.deepEqual(await f.read(B), [result('exact', 'ignored'), result('tag', 'reply'), result('dot', 'reply'), result('gmail-user', 'reply')])
})

test('known auto-replies and delivery reports are ignored without guessing from body, bulk labels or loose subject words', async t => {
  const f = fixture(t)
  const encoded = value => `=?UTF-8?B?${Buffer.from(value).toString('base64')}?=`
  const bn = `${encoded('\u09b8\u09cd\u09ac\u09df\u0982\u0995\u09cd\u09b0\u09bf\u09df ')}\r\n ${encoded('\u0989\u09a4\u09cd\u09a4\u09b0')}: Follow-up`
  const ignored = [
    mail('rfc', { headers: [header('aUtO-sUbMiTtEd', 'aUtO-Replied\r\n\t; owner-email="bot@example.test"')] }),
    mail('generated', { headers: [header('Auto-Submitted', 'auto-generated')] }),
    mail('autoreply', { headers: [header('X-Autoreply', 'Yes')] }),
    mail('autorespond', { headers: [header('X-Autorespond', 'true')] }),
    mail('precedence', { headers: [header('Precedence', 'auto_reply')] }),
    mail('dsn', { headers: [header('Content-Type', 'multipart/report; boundary="test"; REPORT-TYPE="delivery-status"')] }),
    mail('mdn', { headers: [header('Content-Type', 'message/disposition-notification')] }),
    mail('daemon', { from: 'Mail Delivery Subsystem <MAILER-DAEMON@mail.example.test>' }),
    mail('standard-failure', { headers: [header('Subject', 'Delivery Status Notification (Failure)')] }),
    mail('postmaster', { from: 'postmaster@example.test', headers: [header('Subject', 'Undeliverable: Meeting agenda')] }),
    mail('empty-reverse-path', { headers: [header('Return-Path', '<>'), header('Subject', 'No se pudo entregar: Meeting agenda')] }),
    mail('out-of-office', { headers: [header('Subject', 'Out of Office: Re: the plan')] }),
    mail('automatic-reply', { headers: [header('Subject', 'Automatic reply - Meeting agenda')] }),
    mail('automatic-response', { headers: [header('Subject', 'Automatic response: Meeting agenda')] }),
    mail('encoded-es', { headers: [header('Subject', '=?UTF-8?Q?Respuesta_autom=C3=A1tica?=: Meeting agenda')] }),
    mail('encoded-bn', { headers: [header('Subject', bn)] }),
  ]
  const replies = [
    mail('false-markers', { headers: [header('Auto-Submitted', 'no; info=manual'), header('X-Autoreply', 'no'), header('X-Autorespond', 'false'),
      header('Precedence', 'bulk'), header('X-Auto-Response-Suppress', 'All')] }),
    mail('disguised-boundary', { headers: [header('Content-Type', 'multipart/report; boundary="test; report-type=delivery-status"; report-type=feedback-report')] }),
    mail('regular-mail-admin', { from: 'postmaster@example.test', headers: [header('Subject', 'Re: Your domain registration')] }),
    mail('loose-subject', { headers: [header('Subject', 'Out of office hours and automatic reply policy')] }),
    mail('reply-to-auto', { headers: [header('Subject', 'Re: Automatic reply: Meeting agenda')] }),
    mail('not-a-failure', { headers: [header('Subject', 'Undeliverable: reviewing printer contracts')] }),
    mail('not-a-keyword', { headers: [header('Auto-Submitted', 'auto-replied-manually')] }),
    mail('generic-from', { from: 'no-reply@example.test', headers: [header('Subject', 'We can meet tomorrow')] }),
  ]
  f.respond(...ignored, ...replies)
  assert.deepEqual(await f.read(), [...ignored.map(m => result(m.id, 'ignored')), ...replies.map(m => result(m.id, 'reply'))])
})

test('bad or ambiguous From and header envelopes are ignored while their valid IDs and dates are retained', async t => {
  const f = fixture(t)
  const badFroms = [null, 37, '', '<>', 'Display only', '.wrong@host.example', 'a..b@host.example', 'a@invalid', 'a@-host.example',
    'a@example.test, b@example.test', 'Group: a@example.test;', 'a@example.test <b@example.test>', 'Name <a@example.test> b@example.test',
    'Name <a@example.test> <b@example.test>', 'Name <a@example.test', '\r\nFrom: a@example.test', 'a@example.test\u0000', 'a'.repeat(65) + '@example.test']
  const messages = [
    ...badFroms.map((from, i) => mail(`bad-from-${i}`, { from })),
    mail('duplicate', { headers: [header('fROM', 'other@example.test')] }),
    mail('duplicate-null', { headers: [header('From', null)] }),
    mail('malformed-envelope', { headers: [null] }),
    mail('malformed-marker', { headers: [header('Auto-Submitted', null)] }),
    mail('missing-payload', { payload: undefined }),
    mail('null-payload', { payload: null }),
    mail('array-payload', { payload: [] }),
    mail('bad-header-list', { payload: { headers: 'From: a@example.test' } }),
    mail('nested-only', { payload: { headers: [], parts: [{ headers: [header('From', FROM)] }] } }),
    mail('oversized-header', { headers: [header('Subject', 'x'.repeat(16_385))] }),
    mail('too-many-headers', { headers: Array(256).fill(header('Other', 'ignored')) }),
  ]
  f.respond(...messages)
  assert.deepEqual(await f.read(), messages.map(m => result(m.id, 'ignored')))
})

test('rejects invalid linkage, repeated IDs and invalid internal dates instead of returning partial or Date-derived data', async t => {
  const f = fixture(t)
  for (const id of [undefined, null, '', 23, '.', 'a/b', 'a?x=y', 'a#b', 'a%2Fb', 'abc\n', 'x'.repeat(201)]) {
    await assert.rejects(readReplyThread(A, id, new AbortController().signal), /Invalid Gmail thread ID/)
  }
  assert.deepEqual(f.calls, [])
  for (const data of [null, [], {}, { id: THREAD }, thread(null), thread([], 'foreign-thread'), { ...thread([]), error: { code: 403 } }]) {
    f.handle = () => Response.json(data)
    await assert.rejects(f.read(), InvalidReplyThread)
  }
  const good = mail('good')
  const dates = [undefined, null, NOW, '', '-1', '+1', ' 1', '1\n', '1e3', '1.2', '0x14', '8640000000000001', '9'.repeat(17)]
  const forgedDate = header('Date', 'Thu, 01 Jan 2026 00:00:00 GMT')
  for (const bad of [null, [], {}, { ...mail('ghost'), error: {} }, mail('wrong-thread', { threadId: 'foreign-thread' }),
    mail('missing-thread', { threadId: undefined }), mail('bad/id'), mail('x'.repeat(201)), mail('good'), mail('good', { labels: ['DRAFT'] }),
    mail('labels-null', { labels: null }), mail('labels-wrong-type', { labels: 'SENT' }), mail('bad-label', { labels: ['TRASH '] }),
    mail('mixed-label', { labels: ['SENT', null] }), mail('labels-excess', { labels: Array(10_001).fill('Label_1') }),
    ...dates.map(internalDate => mail('forged-timestamp', { internalDate, headers: [forgedDate] })),
  ]) {
    const before = f.calls.length
    f.respond(good, bad)
    await assert.rejects(f.read(), InvalidReplyThread)
    assert.equal(f.calls.length, before + 1)
  }
  f.respond(...Array.from({ length: 2049 }, (_, i) => ({ id: `m-${i}`, threadId: THREAD, internalDate: '1' })))
  await assert.rejects(f.read(), InvalidReplyThread)

  const long = 'x'.repeat(200)
  f.handle = ({ id }) => Response.json(thread([mail(long, { threadId: id, at: 8.64e15 }), mail('epoch', { threadId: id, at: 0 })], id))
  assert.deepEqual(await f.read(A, undefined, long), [result('epoch', 'reply', 0), result(long, 'reply', 8.64e15)])
})

test('propagates 404 and other Gmail errors without fallback requests', async t => {
  const f = fixture(t)
  for (const status of [404, 403, 429, 503]) {
    const before = f.calls.length
    f.handle = () => Response.json({ error: { message: 'private provider text' } }, { status })
    await assert.rejects(f.read(), error => error instanceof GmailRequestError && error.status === status && !error.ambiguous && !error.message.includes('private provider text'))
    assert.equal(f.calls.length, before + 1)
  }
  f.handle = () => new Response(null, { status: 204 })
  await assert.rejects(f.read(), InvalidReplyThread)
  f.handle = () => new Response('{not JSON')
  await assert.rejects(f.read(), /unreadable/)
  f.handle = () => new Response(new Uint8Array(256 * 1024 + 1))
  await assert.rejects(f.read(), GmailResponseTooLarge)
  assert.equal(f.calls.length, 7)
})

test('caller abort, account switch and same-account reactivation discard late responses even with the same bearer', async t => {
  const f = fixture(t), stopped = new AbortController()
  stopped.abort()
  await assert.rejects(f.read(A, stopped.signal), { name: 'AbortError' })
  await assert.rejects(f.read(B), /Inactive/)
  await assert.rejects(f.read({ ...A, email: B.email }), /Inactive/)
  assert.equal(f.calls.length, 0)

  for (const stop of [controller => controller.abort(), () => { f.activate(B); f.activate(A) }, () => f.activate(A)]) {
    const controller = new AbortController()
    let release
    f.handle = () => new Promise(resolve => { release = resolve })
    const pending = f.read(A, controller.signal), request = f.calls.at(-1)
    assert.ok(release); assert.equal(request.signal.aborted, false); assert.equal(request.owner, A.id)
    stop(controller)
    assert.equal(request.signal.aborted, true)
    release(Response.json(thread([mail('late')])))
    await assert.rejects(pending, { name: 'AbortError' })
  }
  assert.equal(f.calls.length, 3)
  f.respond(mail('late'))
  assert.deepEqual(await f.read(), [result('late', 'reply')])
})

test('outer activation guard checks again after the Gmail reader releases its response', async t => {
  const f = fixture(t)
  f.handle = () => {
    const response = Response.json(thread([mail('late')]))
    const reader = response.body.getReader()
    const release = reader.releaseLock.bind(reader)
    t.mock.method(reader, 'releaseLock', () => { release(); f.activate(B); f.activate(A) })
    t.mock.method(response.body, 'getReader', () => reader)
    return response
  }
  await assert.rejects(f.read(), { name: 'AbortError' })
  assert.equal(f.calls.length, 1)
})
