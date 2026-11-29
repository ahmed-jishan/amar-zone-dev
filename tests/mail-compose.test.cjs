'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
require('./register.cjs')
globalThis.fetch = async () => assert.fail('Unstubbed network request')
const { gmailAuth } = require('@/lib/mail/gmailAuth')
const { openMail } = require('@/lib/mail/mailbox')
const { openLetter, listDrafts, letterLimits, draftPageSize, composeNotice } = require('@/lib/mail/gmailCompose')

const A = Object.freeze({ id: 'a', email: 'writer@example.test' }), B = Object.freeze({ id: 'b', email: 'other@example.test' })
const letter = { to: 'reader@example.test', cc: '', bcc: '', subject: 'Stationery', body: 'A private note.' }
const json = (body, status = 200) => Response.json(body, { status })
const enc = s => `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`
const header = (m, key) => m.payload.headers.find(h => h.name.toLowerCase() === key)?.value
const setHeader = (m, name, value) => {
  m.payload.headers = m.payload.headers.filter(h => h.name.toLowerCase() !== name.toLowerCase())
  if (value !== null) m.payload.headers.push({ name, value })
}
const bodyOf = m => Buffer.from(m.payload.body.data, 'base64url').toString()
const newSheet = account => openLetter(account, { kind: 'new' })
const draftSheet = (id, account = A) => openLetter(account, { kind: 'draft', id })
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r }); return { promise, resolve } }

function plain(id, subject = '', text = '', from = A.email) {
  return { id, threadId: `th-${id}`, labelIds: ['DRAFT'], internalDate: '1750000000000', payload: {
    mimeType: 'text/plain', filename: '', headers: Object.entries({ From: from, To: 'reader@example.test', Subject: subject, 'Message-ID': `<${id}@example.test>`, 'Content-Type': 'text/plain; charset=UTF-8' }).map(([name, value]) => ({ name, value })),
    body: { size: Buffer.byteLength(text), data: Buffer.from(text).toString('base64url') },
  } }
}

function parseWire(raw, id) {
  assert.match(raw, /^[A-Za-z0-9_-]+$/)
  const mime = Buffer.from(raw, 'base64url').toString()
  assert.doesNotMatch(mime, /(?<!\r)\n|\r(?!\n)/)
  assert.ok(mime.split('\r\n').every(line => Buffer.byteLength(line) <= 998))
  const [headers, body] = mime.split('\r\n\r\n')
  assert.ok(body.trim().split('\r\n').every(line => line.length <= 76))
  const original = Buffer.from(body, 'base64')
  const m = plain(id, '', original.toString())
  m.payload.headers = headers.split(/\r\n(?![ \t])/).map(line => {
    const pos = line.indexOf(':'); assert.ok(pos > 0)
    return { name: line.slice(0, pos), value: line.slice(pos + 1).trim() }
  })
  assert.equal(header(m, 'content-transfer-encoding'), 'base64')
  assert.equal(header(m, 'content-type'), 'text/plain; charset=UTF-8')
  return m
}

// Real request/response and MIME paths, but isolated identities and in-memory provider mailboxes.
function fixture(t) {
  const box = () => ({ messages: new Map(), drafts: new Map() })
  const f = { boxes: { a: box(), b: box() }, owner: A, lease: new AbortController(), calls: [], writes: [], before: null, afterWrite: null,
    switch(owner) { this.lease.abort(); this.owner = owner; this.lease = new AbortController() },
    addDraft(id, m, a = this.owner) { const b = this.boxes[a.id]; b.drafts.set(id, m.id); b.messages.set(m.id, m); return m },
  }
  const session = account => { if (account.id !== f.owner.id || account.email !== f.owner.email) throw new Error('Inactive mailbox'); return f.owner.id }
  t.mock.method(gmailAuth, 'signalFor', account => { session(account); return f.lease.signal })
  t.mock.method(gmailAuth, 'credential', account => `synthetic-${session(account)}`)
  localStorage.clear()
  t.after(() => assert.equal(localStorage.length, 0, 'No plaintext local draft, bearer, or message marker was persisted'))
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(input), q = url.searchParams, path = url.pathname.replace(/^\/gmail\/v1\/users\/me/, ''), method = init.method
    assert.equal(url.origin, 'https://gmail.googleapis.com'); assert.match(url.pathname, /^\/gmail\/v1\/users\/me\//)
    assert.equal(init.cache, 'no-store'); assert.equal(init.credentials, 'omit'); assert.equal(init.redirect, 'error')
    const owner = new Headers(init.headers).get('Authorization').replace('Bearer synthetic-', '')
    assert.equal(owner, f.owner.id)
    const b = f.boxes[owner], event = { owner, path, method, q, body: init.body && JSON.parse(init.body) }
    f.calls.push(event)
    if (method !== 'GET') f.writes.push(event)
    if (f.before) { const res = await f.before(event); if (res) return res }
    if (method === 'GET' && path === '/drafts') {
      const n = Number(q.get('maxResults')); assert.equal(n, draftPageSize)
      assert.equal(q.get('fields'), 'drafts(id,message(id)),nextPageToken')
      const start = q.get('pageToken') ? Number(q.get('pageToken').split('/')[1]) : 0
      const rows = [...b.drafts]
      return json({ drafts: rows.slice(start, start + n).map(([id, mid]) => ({ id, message: { id: mid } })),
        ...(start + n < rows.length && { nextPageToken: `+row/${start + n}` }) })
    }
    if (method === 'GET' && path.startsWith('/drafts/')) {
      const id = path.split('/').pop(), mid = b.drafts.get(id), m = b.messages.get(mid)
      if (!m) return json({}, 404)
      const message = structuredClone(m)
      if (q.get('format') === 'minimal') delete message.payload
      else { assert.equal(q.get('format'), 'full'); if (!q.get('fields').includes(',data')) delete message.payload.body.data }
      return json({ id, message })
    }
    if (method === 'GET' && path === '/messages') {
      const label = q.get('labelIds'), needle = q.get('q')
      assert.ok(['DRAFT', 'SENT'].includes(label)); assert.match(needle, /^rfc822msgid:postroom\./)
      return json({ messages: [...b.messages.values()].filter(m => m.labelIds.includes(label) && `rfc822msgid:${header(m, 'message-id')?.slice(1, -1)}` === needle).map(m => ({ id: m.id })) })
    }
    if (method === 'GET' && path.startsWith('/messages/')) {
      const m = b.messages.get(path.split('/').pop())
      if (!m) return json({}, 404)
      if (q.get('format') === 'full') return json(m)
      assert.equal(q.get('format'), 'metadata')
      const names = q.getAll('metadataHeaders').map(s => s.toLowerCase())
      return json({ ...m, payload: { headers: m.payload.headers.filter(h => names.includes(h.name.toLowerCase())) } })
    }
    const saving = path === '/drafts' || method === 'PUT'
    assert.ok(method === 'POST' && ['/messages/send', '/drafts/send', '/drafts'].includes(path) || method === 'PUT' && /^\/drafts\/[\w-]+$/.test(path))
    const body = event.body, payload = path === '/messages/send' ? body : body.message, n = f.writes.length
    const m = parseWire(payload.raw, `written-${n}`), id = body.id || `draft-${n}`
    if (body.id) {
      if (method === 'PUT') assert.equal(path, `/drafts/${id}`)
      assert.ok(b.drafts.has(id), 'A replaced/sent draft must exist in this mailbox')
      b.messages.delete(b.drafts.get(id)); b.drafts.delete(id)
    }
    m.threadId = payload.threadId || m.threadId; m.labelIds = saving ? ['DRAFT'] : ['SENT']
    b.messages.set(m.id, m); if (saving) b.drafts.set(id, m.id)
    const ack = { id: m.id, threadId: m.threadId, labelIds: m.labelIds }
    const res = json(saving ? { id, message: ack } : ack)
    return f.afterWrite ? f.afterWrite(event, res) : res
  })
  return f
}

test('compose: Unicode MIME, named international recipients and body round-trip through an explicit Gmail draft save, reopen, update and send', async t => {
  const f = fixture(t), s = await newSheet(A), subject = 'ডাকঘরের চিঠি '.repeat(13) + 'শেষ'
  const fields = { to: '"রায়, অমল" <প্রাপক@bücher.example>', cc: 'Copy <copy@example.test>', bcc: 'blind@example.test', subject, body: 'শুভ সকাল\nBcc: not-a-header@example.test\nশেষ\n' }
  s.review(fields); assert.equal(f.calls.length, 0)
  assert.equal(await s.submit('save', fields), 'accepted')
  const m = f.boxes.a.messages.get('written-1'), words = header(m, 'subject').match(/=\?UTF-8\?B\?([^?]+)\?=/g)
  assert.ok(words.length > 1 && words.every(w => w.length <= 75)); assert.equal(words.map(w => Buffer.from(w.split('?')[3], 'base64').toString()).join(''), subject)
  assert.equal(header(m, 'from'), A.email); assert.match(header(m, 'to'), /=\?UTF-8\?B\?.*\?=\r\n <প্রাপক@xn--bcher-kva\.example>/)
  assert.match(header(m, 'cc'), /<copy@example.test>/); assert.equal(header(m, 'bcc'), 'blind@example.test')
  assert.equal(bodyOf(m), fields.body.replace(/\n/g, '\r\n')); assert.equal(m.payload.headers.filter(h => h.name === 'Bcc').length, 1)
  const reopened = await draftSheet('draft-1'); assert.equal(reopened.readOnly, false)
  assert.deepEqual(reopened.fields, { ...fields, to: '"রায়, অমল" <প্রাপক@xn--bcher-kva.example>', cc: '"Copy" <copy@example.test>' })
  assert.equal(f.writes.length, 1)
  assert.equal(await reopened.submit('save', { ...reopened.fields, body: 'Second edition' }), 'accepted')
  const final = await draftSheet('draft-1'); assert.equal(final.fields.body, 'Second edition')
  assert.equal(await final.submit('send', final.fields), 'accepted')
  assert.deepEqual(f.writes.map(e => [e.method, e.path]), [['POST', '/drafts'], ['PUT', '/drafts/draft-1'], ['POST', '/drafts/send']])
  assert.equal(f.boxes.a.drafts.size, 0); assert.equal(f.boxes.b.messages.size, 0)
})

test('compose: reject malformed inputs, hidden line breaks, duplicates and excess sizes without dispatch; recipient-less drafts are allowed', async t => {
  const f = fixture(t), s = await newSheet(A)
  for (const diff of [{ to: '' }, { to: 'x@example.test\r\nBcc: hidden@example.test' }, { subject: 'first\nFrom: x' },
    { cc: 'READER@EXAMPLE.TEST' }, { cc: 'a@bücher.example', bcc: 'a@XN--BCHER-KVA.EXAMPLE' }, { body: 'lone\ud800' },
    { bcc: 'x@e.test,' }, { to: '"bad <example@example.test>' }, { to: 'me@exa_mple.test' }, { to: 'x@y.test/path' },
    { to: 'bad..local@example.test' }, { to: 'me@one@two.test' }, { to: 'hidden\u202e <x@example.test>' }, { to: 'bad\u0085@example.test' },
    { subject: 'a'.repeat(letterLimits.subject + 1) }, { body: 'x'.repeat(letterLimits.body + 1) },
    { bcc: Array.from({ length: 51 }, (_, i) => `b${i}@example.test`).join(',') }]) {
    await assert.rejects(s.submit('send', { ...letter, ...diff }))
  }
  assert.equal(f.calls.length, 0)
  assert.equal(await s.submit('save', { ...letter, to: '' }), 'accepted')
  assert.equal((await draftSheet('draft-1')).fields.to, '')
  assert.match(composeNotice(new Error('sensitive provider detail'), true), /ডাকবাক্স/)
})

test('compose: long Unicode recipient names still reopen after RFC 2047 expansion and folding', async t => {
  const f = fixture(t), sheet = await newSheet(A)
  const recipients = Array.from({ length: 20 }, (_, i) => `"${'চিঠি'.repeat(41)} ${i}" <r${i}@example.test>`).join(', ')
  assert.ok(recipients.length <= letterLimits.addresses)
  assert.equal(await sheet.submit('save', { ...letter, to: recipients }), 'accepted')
  assert.ok(header(f.boxes.a.messages.get('written-1'), 'to').length > 12_000)
  const draft = await draftSheet('draft-1'); assert.equal(draft.readOnly, false); assert.equal(draft.fields.to, recipients)
})

test('compose: threaded reply pins the exact subject, verified raw Reply-To, and RFC References; a display name cannot inject another recipient', async t => {
  const f = fixture(t), original = plain('incoming', enc('চিঠি'), 'Incoming contents', 'Original <no-reply@example.test>')
  original.threadId = 'thread-original'; original.labelIds = ['INBOX']; setHeader(original, 'References', '<one@x.test> <two@x.test>')
  setHeader(original, 'Reply-To', `${enc('Other <wrong@example.test>, ডাক')} <correct@example.test>`)
  f.boxes.a.messages.set(original.id, original)
  const detail = await openMail(A, original.id), s = await openLetter(A, { kind: 'reply', message: detail })
  assert.equal(s.fields.subject, 'চিঠি'); assert.equal(s.fields.to, '"Other <wrong@example.test>, ডাক" <correct@example.test>'); assert.equal(s.fields.cc, '')
  await assert.rejects(s.submit('send', { ...s.fields, subject: 'Different thread' }), /original thread/); assert.equal(f.writes.length, 0)
  assert.equal(await s.submit('send', { ...s.fields, body: 'উত্তর' }), 'accepted')
  assert.equal(f.writes[0].body.threadId, original.threadId)
  const sent = f.boxes.a.messages.get('written-1')
  assert.equal(header(sent, 'in-reply-to'), '<incoming@example.test>')
  assert.equal(header(sent, 'references').replace(/\r\n /g, ' '), '<one@x.test> <two@x.test> <incoming@example.test>')
  assert.doesNotMatch(header(sent, 'to'), /wrong@example|,|no-reply/); assert.match(header(sent, 'to'), /<correct@example.test>$/)
  assert.equal(header(sent, 'subject'), enc('চিঠি'))
  await assert.rejects(openLetter(A, { kind: 'reply', message: { ...detail } }), /session/)
  for (const bad of [null, '<missing-domain>', '<bad..id@x.test>', '<x@y.test>\r\nBcc: bad@x.test']) {
    setHeader(original, 'Message-ID', bad); await assert.rejects(openLetter(A, { kind: 'reply', message: detail }))
  }
  assert.equal(f.writes.length, 1)
})

test('compose: a reply to own Sent message targets original non-self recipients; saved reply remains in the original thread', async t => {
  const f = fixture(t), m = plain('earlier', 'Thread subject', 'Mail', A.email)
  m.labelIds = ['SENT']; setHeader(m, 'To', `${A.email}, "Other, writer" <reader@example.test>`); setHeader(m, 'In-Reply-To', '<ancestor@example.test>'); f.boxes.a.messages.set(m.id, m)
  const sheet = await openLetter(A, { kind: 'reply', message: await openMail(A, m.id) })
  assert.equal(sheet.fields.to, '"Other, writer" <reader@example.test>')
  await sheet.submit('save', sheet.fields)
  assert.equal(header(f.boxes.a.messages.get('written-1'), 'references').replace(/\r\n /g, ' '), '<ancestor@example.test> <earlier@example.test>')
  const reopened = await draftSheet('draft-1'); assert.equal(reopened.threaded, true)
  assert.equal(await reopened.submit('send', reopened.fields), 'accepted'); assert.equal(f.writes[1].body.message.threadId, m.threadId)
})

test('compose: forward starts a fresh plain-text message, excluding Bcc, attached files and alternate HTML', async t => {
  const f = fixture(t), m = plain('forwarded', 'A private letter', 'এটুকুই পাঠান', 'sender@example.test')
  const text = structuredClone(m.payload); setHeader(m, 'Bcc', 'secret@example.test')
  setHeader(m, 'Content-Type', 'multipart/mixed; boundary="fixture"')
  m.labelIds = ['INBOX']; m.payload.mimeType = 'multipart/mixed'; m.payload.body = { size: 0 }; m.payload.parts = [text,
    { mimeType: 'application/pdf', filename: 'Private.pdf', body: { size: 8, attachmentId: 'never-fetch-me' } },
    { mimeType: 'text/html', body: { size: 10, data: Buffer.from('<p>secret</p>').toString('base64url') } }]
  f.boxes.a.messages.set(m.id, m)
  const sheet = await openLetter(A, { kind: 'forward', message: await openMail(A, m.id) }, undefined, true)
  assert.equal(sheet.threaded, false); assert.equal(sheet.fields.to, ''); assert.match(sheet.fields.body, /মূল চিঠি/)
  assert.equal(await sheet.submit('send', { ...sheet.fields, to: 'new@example.test' }), 'accepted')
  const sent = f.boxes.a.messages.get('written-1'); assert.equal(f.writes[0].body.threadId, undefined); assert.equal(header(sent, 'references'), undefined)
  assert.match(bodyOf(sent), /এটুকুই পাঠান/); assert.doesNotMatch(bodyOf(sent), /secret|Private.pdf|attachmentId/)
  assert.ok(!f.calls.some(c => c.path.includes('/attachments/')))
})

test('compose: draft ledger pages actual provider IDs, fetches only row metadata, and never writes', async t => {
  const f = fixture(t)
  for (let i = 0; i < draftPageSize + 2; i++) f.addDraft(`d-${i}`, plain(`m-${i}`, enc(`খসড়া ${i}`), 'Do not fetch body'))
  const first = await listDrafts(A); assert.equal(first.items.length, draftPageSize); assert.equal(first.items[0].subject, 'খসড়া 0')
  assert.equal(first.next, '+row/12'); const next = await listDrafts(A, first.next); assert.equal(next.next, undefined)
  assert.deepEqual(next.items.map(x => x.id), ['d-12', 'd-13'])
  assert.ok(f.calls.filter(c => c.path.startsWith('/messages/')).every(c => c.q.get('format') === 'metadata' && !/body|snippet|data/.test(c.q.get('fields'))))
  f.before = e => e.path === '/drafts' ? json({ drafts: [], nextPageToken: first.next }) : null
  await assert.rejects(listDrafts(A, first.next), /could not be verified/)
  await assert.rejects(listDrafts(A, '\nunsafe'))
  f.switch(B); f.before = null; assert.deepEqual((await listDrafts(B)).items, []); assert.equal(f.writes.length, 0)
})

test('compose: rich MIME, attachments, ambiguous headers, aliases and unrepresentable plain drafts remain read-only and unchanged', async t => {
  const f = fixture(t)
  for (const [i, change] of [m => { m.payload.mimeType = 'text/html' }, m => { m.payload.mimeType = 'multipart/alternative' },
    m => { m.payload.filename = 'notes.txt' }, m => { m.payload.parts = [{ partId: '1' }] }, m => { m.payload.body.attachmentId = 'attachment' },
    m => setHeader(m, 'Reply-To', 'different@example.test'), m => setHeader(m, 'From', B.email), m => setHeader(m, 'Content-Type', 'text/plain; format=flowed'),
    m => setHeader(m, 'X-Private-Feature', 'retain this'), m => setHeader(m, 'Content-Disposition', 'attachment; filename=important.txt'),
    m => m.payload.headers.push({ name: 'Bcc', value: 'x@example.test\r\nTo: unexpected@example.test' }),
    m => { m.payload.body.size = 1_000_000 }, m => { m.payload.body.size += 1 },
    m => { m.payload.body = { size: 2, data: Buffer.from([0xff, 0xff]).toString('base64url') } },
    m => { m.payload.headers.push({ name: 'To', value: 'duplicate@example.test' }) }, m => setHeader(m, 'Subject', '=?unknown?B?QQ==?=')].entries()) {
    const m = plain(`m-${i}`, 'Protected text', 'Text'); change(m); f.addDraft(`d-${i}`, m)
    const before = JSON.stringify(m), count = f.calls.length, sheet = await draftSheet(`d-${i}`)
    assert.equal(sheet.readOnly, true, `case ${i}`); assert.equal(sheet.fields.body, '')
    if (i < 12) assert.ok(f.calls.slice(count).every(c => !c.q.get('fields').includes(',data')), 'No attachment/rich body fetch')
    await assert.rejects(sheet.submit('save', letter), /Read-only/); await assert.rejects(sheet.submit('send', letter), /Read-only/)
    assert.equal(f.writes.length, 0); assert.equal(JSON.stringify(m), before)
  }
})

test('compose: reopened drafts cannot overwrite or send a newer rich version, a missing draft, or a different revision returned during a read', async t => {
  const f = fixture(t); f.addDraft('constant-id', plain('original-version', 'Old', 'Old contents'))
  const sheet = await draftSheet('constant-id'), rich = plain('new-version', 'External edit', 'External HTML')
  rich.payload.mimeType = 'text/html'; f.addDraft('constant-id', rich)
  await assert.rejects(sheet.submit('save', letter), /draft changed/); await assert.rejects(sheet.submit('send', letter), /draft changed/)
  assert.equal((await draftSheet('constant-id')).readOnly, true); assert.equal(f.writes.length, 0)
  f.boxes.a.drafts.delete('constant-id'); await assert.rejects(sheet.submit('send', letter), /draft changed/)
  f.addDraft('changing-read', plain('earlier')); f.before = e => {
    if (e.path === '/drafts/changing-read' && e.q.get('fields').includes(',data')) f.addDraft('changing-read', plain('newer'))
  }
  await assert.rejects(draftSheet('changing-read'), /draft changed/); assert.equal(f.writes.length, 0)
})

test('compose: duplicate clicks cannot dispatch a second request, even before the first promise resolves', async t => {
  const f = fixture(t), s = await newSheet(A), entered = deferred(), release = deferred()
  f.afterWrite = async (_, res) => { entered.resolve(); await release.promise; return res }
  const first = s.submit('send', letter); await entered.promise
  await assert.rejects(s.submit('send', letter), /already/); await assert.rejects(s.submit('save', letter), /already/)
  assert.equal(f.writes.length, 1); release.resolve(); assert.equal(await first, 'accepted')
  await assert.rejects(s.submit('send', letter), /already/); assert.equal(f.writes.length, 1)
})

test('compose: A -> B -> A invalidates stale letters, source details and in-flight draft preflight without dispatching an old edit', async t => {
  const f = fixture(t), draft = f.addDraft('same-id', plain('a-version', 'Account A only', 'A private body'))
  f.addDraft('same-id', plain('b-version', 'Account B only', 'B private body', B.email), B)
  const detail = await openMail(A, draft.id), s = await draftSheet('same-id'), entered = deferred(), release = deferred()
  f.before = async e => { if (e.q.get('format') === 'minimal') { entered.resolve(); await release.promise } }
  const saving = s.submit('save', letter); await entered.promise
  f.switch(B); assert.equal((await draftSheet('same-id', B)).fields.body, 'B private body')
  await assert.rejects(openLetter(B, { kind: 'forward', message: detail }), /session/)
  f.switch(A); release.resolve(); await assert.rejects(saving); assert.equal(f.writes.length, 0)
  await assert.rejects(s.submit('send', letter)); await assert.rejects(openLetter(A, { kind: 'reply', message: detail })); assert.equal(f.writes.length, 0)
  f.before = null; const fresh = await draftSheet('same-id'); assert.equal(fresh.fields.body, 'A private body')
  assert.equal(await fresh.submit('save', { ...fresh.fields, body: 'New A edit' }), 'accepted')
  assert.deepEqual(f.writes.map(w => w.owner), ['a']); assert.equal(bodyOf(f.boxes.b.messages.get('b-version')), 'B private body')
})

test('compose: lost acknowledgements, 5xx, empty 2xx and malformed acknowledgements never replay; Check Sent requires a matching label, RFC Message-ID and sender', async t => {
  const f = fixture(t)
  for (const response of [() => { throw new TypeError('Connection ended') }, () => json({}, 500), () => new Response(null, { status: 204 }),
    () => json({ id: 'some-id', threadId: 'thread', labelIds: ['DRAFT'] }), () => new Response('bad json', { status: 200 })]) {
    f.afterWrite = response
    const sheet = await newSheet(A), n = f.writes.length
    assert.equal(await sheet.submit('send', letter), 'unknown'); assert.equal(f.writes.length, n + 1)
    await assert.rejects(sheet.submit('send', letter), /already/); await assert.rejects(sheet.submit('save', letter), /already/)
    const m = f.boxes.a.messages.get(`written-${n + 1}`), marker = header(m, 'message-id')
    m.labelIds = []; assert.equal(await sheet.reconcile(), false); m.labelIds = ['SENT']
    setHeader(m, 'From', B.email); assert.equal(await sheet.reconcile(), false); setHeader(m, 'From', A.email)
    f.before = e => e.path === '/messages' ? json({ messages: [{ id: m.id }] }) : null
    setHeader(m, 'Message-ID', '<other@example.test>'); assert.equal(await sheet.reconcile(), false)
    setHeader(m, 'Message-ID', marker); f.before = null; assert.equal(await sheet.reconcile(), true)
    await assert.rejects(sheet.submit('send', letter)); assert.equal(f.writes.length, n + 1)
  }
})

test('compose: a late send response after reactivation is not claimed as success or checked in a different mailbox', async t => {
  const f = fixture(t), sheet = await newSheet(A), entered = deferred(), release = deferred()
  f.afterWrite = async (_, response) => { entered.resolve(); await release.promise; return response }
  const sent = sheet.submit('send', letter); await entered.promise; f.switch(B); f.switch(A); release.resolve()
  assert.equal(await sent, 'unknown'); await assert.rejects(sheet.reconcile()); await assert.rejects(sheet.submit('send', letter))
  assert.deepEqual(f.calls.map(call => [call.method, call.owner]), [['POST', 'a']]); assert.equal(f.boxes.b.messages.size, 0)
})

test('compose: lost draft creation can be reconciled by read-only check; wrong draft ID ack stays ambiguous; an explicit 4xx refusal is not acceptance', async t => {
  const f = fixture(t), s = await newSheet(A)
  f.afterWrite = () => new Response(null, { status: 204 })
  assert.equal(await s.submit('save', letter), 'unknown'); await assert.rejects(s.submit('save', letter)); assert.equal(await s.reconcile(), true)
  assert.equal(f.writes.length, 1); const reopened = await draftSheet('draft-1')
  f.afterWrite = () => json({ id: 'different-draft', message: { id: 'message', threadId: 'thread', labelIds: ['DRAFT'] } })
  assert.equal(await reopened.submit('save', letter), 'unknown'); assert.equal(await reopened.reconcile(), true)
  const fresh = await newSheet(A); f.before = e => e.method !== 'GET' ? json({}, 400) : null
  await assert.rejects(fresh.submit('send', letter), /Gmail refused/); assert.equal(f.writes.length, 3)
  f.before = f.afterWrite = null; assert.equal(await fresh.submit('send', letter), 'accepted'); assert.equal(f.writes.length, 4)
})

// Opt in to the actual dialog/Back path without a Next export, OAuth configuration or network.
async function composeBrowser(t) {
  const { chromium } = require('playwright-core'), ts = require('typescript'), fs = require('node:fs')
  const browser = await chromium.launch({ headless: true, executablePath: process.env.SELFSYNC_CHROMIUM_PATH || undefined,
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'], proxy: { server: 'http://127.0.0.1:9' } })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 320, height: 568 } })
  page.setDefaultTimeout(5000)
  const errors = []; page.on('pageerror', err => errors.push(err.message))
  await page.route('**/*', r => r.request().url() === 'http://127.0.0.1/compose' ? r.fulfill({ contentType: 'text/html', body: '<main id="root"></main>' }) : r.abort())
  await page.goto('http://127.0.0.1/compose')
  await page.addScriptTag({ path: 'node_modules/react/umd/react.development.js' })
  await page.addScriptTag({ path: 'node_modules/react-dom/umd/react-dom.development.js' })
  await page.evaluate(() => { window.react = window.React })
  await page.addScriptTag({ path: 'node_modules/lucide-react/dist/umd/lucide-react.min.js' })
  await page.addStyleTag({ content: '*{box-sizing:border-box} body{margin:0} h2,h3,p,dl,dd{margin:0} button,input,textarea,fieldset{font:inherit;border:none;background:transparent}' })
  await page.addStyleTag({ path: 'src/features/mail/composer.css' })
  await page.evaluate(() => {
    const lease = new AbortController(), auth = { signalFor: () => lease.signal, credential: () => 'synthetic' }
    window.modules = { react: React, 'lucide-react': LucideReact, './composer.css': {}, './mailbox': {},
      './gmailAuth': { gmailAuth: auth }, '@/lib/mail/gmailAuth': { gmailAuth: auth }, './gmailRequest': {
        async gmailRequest(_, url, opts) { window.calls.push(opts.method || 'GET'); return url.includes('/messages?') ? {} : undefined },
      } }
    window.calls = []; window.require = name => window.modules[name]
  })
  for (const [file, name] of [['src/lib/mail/gmailCompose.ts', '@/lib/mail/gmailCompose'], ['src/features/mail/MailComposer.tsx', 'composer']]) {
    const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file, compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React,
    } }).outputText
    await page.addScriptTag({ content: `{const exports={};${js}\nwindow.modules[${JSON.stringify(name)}]=exports;}` })
  }
  t.after(() => assert.deepEqual(errors, []))
  return page
}

if (process.env.POSTROOM_COMPOSE_BROWSER === '1') test('compose: native modal, keyboard and browser Back, bilingual layout, and ambiguous send controls', async t => {
  const page = await composeBrowser(t)
  await page.evaluate(a => {
    function App() {
      const [opened, set] = React.useState(false)
      return React.createElement(React.Fragment, null, React.createElement('button', { id: 'opener', onClick: () => set(true) }, 'Open'),
        opened && React.createElement(window.modules.composer.default, { account: a, bn: document.documentElement.lang === 'bn', seed: { kind: 'new' },
          onClose: () => set(false), onSent: () => { throw Error('Unverified send') }, onSaved: () => { throw Error('Unverified draft') } }))
    }
    ReactDOM.createRoot(document.querySelector('#root')).render(React.createElement(React.StrictMode, null, React.createElement(App)))
  }, A)
  const dialog = page.getByRole('dialog'), button = name => dialog.getByRole('button', { name, exact: true })
  for (const [width, bn] of [[320, false], [900, true], [320, true]]) {
    await page.setViewportSize({ width, height: 640 })
    await page.evaluate(bn => { document.documentElement.lang = bn ? 'bn' : 'en'; document.documentElement.classList.toggle('dark', bn) }, bn)
    await page.locator('#opener').click()
    const to = dialog.getByLabel(bn ? 'প্রাপক' : 'To', { exact: true }), message = dialog.getByLabel(bn ? 'বার্তা' : 'Message', { exact: true })
    await to.waitFor(); await page.waitForFunction(() => document.activeElement?.tagName === 'INPUT')
    assert.ok(await to.evaluate(el => el === document.activeElement))
    await to.fill('reader@example.test'); await button(bn ? 'অনুলিপি / গোপন অনুলিপি' : 'Cc / Bcc').click()
    await message.fill('Unsaved চিঠি'); await page.goBack({ waitUntil: 'commit' })
    await button(bn ? 'লেখা চালিয়ে যান' : 'Keep editing').press('Enter')
    assert.equal(await message.inputValue(), 'Unsaved চিঠি')
    const layout = await dialog.evaluate(el => ({ modal: el.matches(':modal'), overflow: [el, ...el.querySelectorAll(':scope > *,fieldset,.letter-line')]
      .filter(n => n.scrollWidth > n.clientWidth + 1).map(n => [n.className, n.scrollWidth, n.clientWidth]) }))
    assert.deepEqual(layout, { modal: true, overflow: [] }, `${width}px ${bn ? 'bn' : 'en'}: ${JSON.stringify(layout)}`)
    if (bn) {
      await page.keyboard.press('Escape'); await button('পরিবর্তন বাদ দিন').click()
    } else {
      await button('Send').click(); assert.deepEqual(await page.evaluate(() => window.calls), [])
      await button('Confirm send').click(); await button('Check Sent').click()
      await dialog.getByText('No verified match yet.', { exact: false }).waitFor()
      assert.equal(await button('Send').count(), 0); assert.deepEqual(await page.evaluate(() => window.calls), ['POST', 'GET'])
      await page.keyboard.press('Escape'); await dialog.locator('footer').getByRole('button', { name: 'Close letter' }).click()
    }
    await dialog.waitFor({ state: 'hidden' }); await page.waitForFunction(() => !history.state?.postroomLetter)
    assert.equal(await page.evaluate(() => document.activeElement.id), 'opener')
    assert.equal(await page.evaluate(() => localStorage.length), 0)
  }
})

if (process.env.POSTROOM_COMPOSE_BROWSER === '1') test('compose: interrupted editing in the unlocked page', async t => {
  const page = await composeBrowser(t), dialog = page.getByRole('dialog')
  const fields = { to: 'private@example.test', cc: 'copy@example.test', bcc: 'hidden@example.test', subject: 'A private subject', body: 'শেষ অক্ষরটিও থাকবে' }
  await page.evaluate(({ a, b }) => {
    const p = window.probe = { vault: {}, events: [], writes: [], gates: [], mode: 'ack', seq: 0 }
    let account, lease = new AbortController()
    p.expire = () => lease.abort()
    window.modules['./gmailAuth'].gmailAuth.signalFor = expected => {
      if (p.expireOnCheck) { p.expireOnCheck = false; p.expire() }
      if (lease.signal.aborted || account.id !== expected.id || account.email !== expected.email) throw Error('Inactive fixture mailbox')
      return lease.signal
    }
    const api = window.modules['@/lib/mail/gmailCompose'], originalOpen = api.openLetter
    api.openLetter = async (...args) => {
      const sheet = await originalOpen(...args)
      if (p.holdOpen) await new Promise(resolve => p.gates.push(resolve))
      return sheet
    }
    window.modules['./gmailRequest'].gmailRequest = async (owner, url, options) => {
      const path = url.split('?')[0]
      if (options.method === 'POST') {
        p.events.push(`write:${owner.id}`); p.writes.push({ path, body: options.body })
        if (p.mode === 'hold') await new Promise(resolve => { p.releaseWrite = resolve })
        if (p.mode === 'unknown') return undefined
        return path === '/drafts' ? { id: 'new-id', message: { id: 'new-draft', threadId: 'fresh', labelIds: ['DRAFT'] } }
          : { id: 'new-sent', threadId: 'fresh', labelIds: ['SENT'] }
      }
      if (path === '/messages') return {}
      if (path !== '/drafts/source') throw Error('Unexpected request')
      return { id: 'source', message: { id: 'source-version', threadId: 'original-thread', labelIds: ['DRAFT'], payload: {
        mimeType: 'text/plain', body: { size: 4, data: 'bWFpbA' }, headers: Object.entries({ From: a.email, To: 'source@example.test',
          Subject: 'Original conversation', 'In-Reply-To': '<source@example.test>', References: '<source@example.test>' }).map(([name, value]) => ({ name, value })),
      } } }
    }
    function App() {
      const [editor, set] = React.useState(null)
      p.open = ({ id, draft, restore, bn, hold }) => {
        lease.abort(); account = id === 'b' ? b : a; lease = new AbortController(); p.holdOpen = hold
        set({ key: ++p.seq, account, bn, seed: draft ? { kind: 'draft', id: 'source' } : { kind: 'new' }, initialFields: restore ? p.vault[account.id] : undefined })
      }
      p.unmount = () => ReactDOM.flushSync(() => set(null))
      if (!editor) return null
      const key = editor.account.id
      return React.createElement(window.modules.composer.default, { ...editor,
        onInterrupted: copy => { if (!Object.isFrozen(copy)) throw Error('Mutable recovery'); p.events.push(`interrupted:${key}`); p.vault[key] = copy },
        onDiscard: () => { p.events.push(`discard:${key}`); delete p.vault[key]; if (p.expireOnDiscard) p.expire() },
        onWriteStart: () => { p.events.push(`start:${key}`); delete p.vault[key] },
        onClose: () => { p.events.push(`close:${key}`); set(null) },
        onSent: () => p.events.push(`sent:${key}`), onSaved: () => p.events.push(`saved:${key}`),
      })
    }
    ReactDOM.createRoot(document.querySelector('#root')).render(React.createElement(React.StrictMode, null, React.createElement(App)))
  }, { a: A, b: B })
  await page.waitForFunction(() => window.probe.open)
  const show = async (options = {}) => {
    await page.evaluate(opts => window.probe.open(opts), options)
    if (!options.hold) await dialog.locator('textarea').waitFor()
  }
  const hidden = async () => { await dialog.waitFor({ state: 'hidden' }); await page.waitForFunction(() => !history.state?.postroomLetter) }
  const expire = async () => { await page.evaluate(() => { window.probe.expire(); window.probe.expire() }); await hidden() }
  const snapshot = () => page.evaluate(() => ({ vault: window.probe.vault, events: window.probe.events, writes: window.probe.writes, storage: localStorage.length + sessionStorage.length }))
  const button = name => dialog.getByRole('button', { name, exact: true })

  await t.test('the original mailbox receives the last input exactly once, before close; another mailbox sees no text', async () => {
    await show(); await button('Cc / Bcc').click()
    for (const [key, name] of [['to', 'To'], ['cc', 'Cc'], ['bcc', 'Bcc'], ['subject', 'Subject']]) await dialog.getByLabel(name, { exact: true }).fill(fields[key])
    await page.evaluate(() => { window.probe.expireOnCheck = true })
    await dialog.getByLabel('Message', { exact: true }).fill(fields.body); await hidden()
    assert.deepEqual(await snapshot(), { vault: { a: fields }, events: ['interrupted:a', 'close:a'], writes: [], storage: 0 })
    await show({ id: 'b', restore: true }); assert.equal(await dialog.locator('textarea').inputValue(), '')
    assert.doesNotMatch(await dialog.innerText(), /Recovered|private@example|শেষ অক্ষর/)
    await button('Close letter').click(); await hidden(); assert.deepEqual((await snapshot()).vault, { a: fields })
  })

  await t.test('early expiry and ordinary unmount leave the existing copy untouched; explicit discard removes it without provider writes', async () => {
    const before = (await snapshot()).events.length
    await show({ restore: true, hold: true }); await page.waitForFunction(() => window.probe.gates.length > 0); await expire()
    await page.evaluate(() => window.probe.gates.splice(0).forEach(release => release()))
    assert.deepEqual((await snapshot()).events.slice(before), ['close:a']); assert.deepEqual((await snapshot()).vault, { a: fields })
    await show({ restore: true, bn: true }); await dialog.getByText(/অস্থায়ী স্মৃতি থেকে/).waitFor()
    assert.equal(await dialog.getByLabel('গোপন অনুলিপি (Bcc)', { exact: true }).inputValue(), fields.bcc)
    assert.equal(await dialog.locator('textarea').inputValue(), fields.body)
    await dialog.locator('textarea').fill('Not retained on unmount'); await page.evaluate(() => { window.probe.unmount(); window.probe.expire() }); await hidden()
    assert.deepEqual((await snapshot()).vault, { a: fields }); assert.deepEqual((await snapshot()).events.slice(before), ['close:a'])
    await show({ restore: true }); await dialog.getByText(/Recovered from memory as a new letter/).waitFor()
    await page.keyboard.press('Escape'); await page.evaluate(() => { window.probe.expireOnDiscard = true })
    await button('Discard changes').click(); await hidden()
    const s = await snapshot(); assert.deepEqual(s.events.slice(before), ['close:a', 'discard:a', 'close:a']); assert.deepEqual(s.vault, {}); assert.deepEqual(s.writes, []); assert.equal(s.storage, 0)
  })

  await t.test('an interrupted threaded Gmail draft is restored only as new text; review does not write and an unknown send cannot be recovered', async () => {
    await page.evaluate(value => { window.probe.vault.a = value }, fields)
    await show({ draft: true, restore: true }); assert.doesNotMatch(await dialog.innerText(), /Recovered from memory/)
    assert.equal(await dialog.getByLabel('Subject', { exact: true }).inputValue(), 'Original conversation'); assert.equal(await dialog.locator('textarea').inputValue(), 'mail')
    await dialog.locator('textarea').fill('Edited text'); await expire()
    const draftText = { to: 'source@example.test', cc: '', bcc: '', subject: 'Original conversation', body: 'Edited text' }
    assert.deepEqual((await snapshot()).vault, { a: draftText })
    await show({ restore: true }); assert.equal(await dialog.getByLabel('Subject', { exact: true }).getAttribute('readonly'), null)
    const before = (await snapshot()).events.length
    await button('Send').click(); assert.deepEqual((await snapshot()).vault, { a: draftText }); assert.deepEqual((await snapshot()).writes, [])
    await page.evaluate(() => { window.probe.mode = 'unknown' }); await button('Confirm send').click(); await button('Check Sent').click()
    await dialog.getByText(/No verified match yet/).waitFor(); await expire()
    const s = await snapshot(); assert.deepEqual(s.events.slice(before), ['start:a', 'write:a', 'close:a']); assert.deepEqual(s.vault, {}); assert.equal(s.writes.length, 1)
    assert.equal(s.writes[0].path, '/messages/send'); assert.deepEqual(Object.keys(s.writes[0].body), ['raw'])
    assert.doesNotMatch(Buffer.from(s.writes[0].body.raw, 'base64url').toString(), /^(?:In-Reply-To|References):/im); assert.equal(s.storage, 0)
  })

  await t.test('confirmed save clears the recovery before dispatch, including expiry in flight; acknowledged writes still use the success callbacks', async () => {
    await page.evaluate(value => { window.probe.vault.a = value; window.probe.mode = 'hold' }, fields)
    const before = (await snapshot()).events.length
    await show({ restore: true }); await button('Save draft').click(); await page.waitForFunction(() => window.probe.releaseWrite)
    assert.deepEqual((await snapshot()).vault, {}); await expire(); await page.evaluate(() => { window.probe.releaseWrite(); window.probe.mode = 'ack' })
    assert.deepEqual((await snapshot()).events.slice(before), ['start:a', 'write:a', 'close:a'])
    for (const action of ['Save draft', 'Send']) {
      await page.evaluate(value => { window.probe.vault.a = value }, fields); await show({ restore: true }); await button(action).click()
      if (action === 'Send') await button('Confirm send').click()
      await hidden(); assert.deepEqual((await snapshot()).events.slice(-4), ['start:a', 'write:a', action === 'Send' ? 'sent:a' : 'saved:a', 'close:a'])
    }
    assert.deepEqual((await snapshot()).vault, {}); assert.equal((await snapshot()).storage, 0)
  })
})
