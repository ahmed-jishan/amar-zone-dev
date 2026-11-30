'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
require('./register.cjs')
const { GMAIL_BASE, gmailAuth } = require('@/lib/mail/gmailAuth')
const { gmailRequest, GmailRequestError } = require('@/lib/mail/gmailRequest')
const { collectJobChanges } = require('@/lib/mail/jobSync')

const A = Object.freeze({ id: 'account-a', email: 'a@example.test' }), B = Object.freeze({ id: 'account-b', email: 'b@example.test' })
const START = '9007199254740993', END = '18446744073709551615', TOKEN = 'page+/=opaque'
const historyFields = 'history(id,messages(id),messagesAdded(message(id)),messagesDeleted(message(id)),labelsAdded(message(id)),labelsRemoved(message(id))),nextPageToken,historyId'
const rowFields = 'id,threadId,internalDate,labelIds,snippet,payload(headers(name,value))'
const json = (data, status = 200) => Response.json(data, { status })
const ref = id => ({ id }), event = id => ({ message: { id } })
const change = (...ids) => ({ historyId: END, history: [{ id: END, messagesAdded: ids.map(event) }] })
const header = (name, value) => ({ name, value })
const incoming = 'Hiring <hiring@canopy.example.test>'
function message(id, { subject = 'Meeting notes', from = incoming, to = A.email, ...extra } = {}) {
  return { id, threadId: 'canopy-thread', labelIds: ['INBOX', 'UNREAD'], internalDate: '1795770000000', snippet: 'Private preview',
    payload: { headers: [header('From', from), header('To', to), header('Subject', subject)] }, ...extra }
}
function deferred() {
  let resolve
  const promise = new Promise(r => { resolve = r })
  return { resolve, promise }
}

// Only credentials/activation and Gmail HTTP are synthetic. Requests, byte limits, row parsing and classification are real.
function fixture(t) {
  let active = A, lease = new AbortController()
  const f = { calls: [], handle: () => assert.fail('Unexpected Gmail read'), switchTo(account) {
    const old = lease; active = account; lease = new AbortController(); old.abort()
  } }
  t.mock.method(gmailAuth, 'credential', account => {
    if (!active || active.id !== account.id || active.email !== account.email) throw new Error('Inactive Gmail account.')
    return `synthetic-${active.id}`
  })
  t.mock.method(gmailAuth, 'signalFor', account => { gmailAuth.credential(account); return lease.signal })
  t.mock.method(gmailAuth, 'invalidate', (token, captured) => { if (active && token === `synthetic-${active.id}` && captured === lease.signal) f.switchTo(null) })
  for (const method of ['setItem', 'removeItem', 'clear']) {
    const writer = t.mock.method(localStorage, method, () => assert.fail('The transport must not persist data.'))
    t.after(() => assert.equal(writer.mock.callCount(), 0))
  }
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(input), params = url.searchParams, fields = params.get('fields'), format = params.get('format')
    assert.ok(url.href.startsWith(`${GMAIL_BASE}/`), 'no remote or message-supplied URL')
    assert.equal(init.method, 'GET'); assert.equal(init.body, undefined); assert.equal(init.credentials, 'omit')
    assert.equal(init.cache, 'no-store'); assert.equal(init.redirect, 'error'); assert.equal(init.referrerPolicy, 'no-referrer')
    const owner = active.id, path = url.pathname.slice(new URL(GMAIL_BASE).pathname.length)
    assert.equal(new Headers(init.headers).get('Authorization'), `Bearer synthetic-${owner}`)
    const page = params.get('pageToken'), start = params.get('startHistoryId'), paging = page === null ? {} : { pageToken: page }
    if (path === '/profile') assert.deepEqual([...params], [['fields', 'historyId']])
    else if (path === '/messages') assert.deepEqual(Object.fromEntries(params), { q: 'newer_than:90d -in:drafts', includeSpamTrash: 'false',
      maxResults: '100', fields: 'messages(id),nextPageToken', ...paging })
    else if (path === '/history') {
      assert.match(start, /^\d+$/); assert.deepEqual(Object.fromEntries(params), { startHistoryId: start, maxResults: '100', fields: historyFields, ...paging })
    } else {
      assert.match(path, /^\/messages\/[\w-]+$/)
      if (format === 'metadata') {
        assert.deepEqual([...new Set(params.keys())].sort(), ['fields', 'format', 'metadataHeaders'])
        assert.equal(fields, rowFields); assert.deepEqual(params.getAll('metadataHeaders'), ['From', 'To', 'Subject', 'Date'])
      } else assert.deepEqual(Object.fromEntries(params), { format: 'full', fields: 'id,snippet' })
    }
    const request = { path, owner, page, start, format, id: path.split('/')[2], signal: init.signal }
    f.calls.push(request)
    return f.handle(request)
  })
  f.sync = (history = null, tracked = [], progress, signal = new AbortController().signal, account = A) => collectJobChanges(account, history, tracked, signal, progress)
  return f
}

test('initial scan captures a pre-list cursor, reads every page including archived and sent, and catches a concurrent new reply', async t => {
  const f = fixture(t), progress = [], excluded = ['spam', 'trash', 'draft'], secret = 'PRIVATE-UNRELATED-TEXT https://tracker.invalid/open'
  let live = 0, peak = 0
  f.handle = async ({ path, id, format, start, page }) => {
    if (path === '/profile') return json({ historyId: START })
    if (path === '/messages') {
      if (page === null) return json({ messages: ['sent', 'archived', ...excluded, 'vanished'].map(ref), nextPageToken: TOKEN })
      assert.equal(page, TOKEN); return json({ messages: ['archived', 'neutral', 'cutoff', 'erased'].map(ref) })
    }
    if (path === '/history') {
      assert.equal(start, START); assert.equal(page, null)
      return json({ historyId: END, history: [{ id: END, messagesAdded: [event('sent'), event('raced')], messagesDeleted: [event('erased')] }] })
    }
    peak = Math.max(peak, ++live); await new Promise(setImmediate); live--
    if (format === 'full') {
      assert.equal(id, 'raced'); return json({ id, snippet: 'We would like to invite you to interview for the Software Engineer role at Canopy Press.' })
    }
    if (id === 'sent') return json(message(id, { labelIds: ['SENT'], from: A.email, to: incoming,
      subject: '=?UTF-8?Q?Application_for_Software_Engineer_at_Canopy_Press?=', snippet: secret }))
    if (id === 'archived') return json(message(id, { labelIds: undefined, subject: 'Application received: Software Engineer at Canopy Press' }))
    if (id === 'raced') return json(message(id, { snippet: undefined }))
    if (id === 'neutral') {
      const neutral = message(id, { internalDate:undefined, snippet:secret })
      // Even an over-broad server response must not offer MIME bytes, attachments or links to the classifier.
      neutral.payload.parts = [{ mimeType:'text/plain', body:{data:Buffer.from('Interview invitation for Software Engineer').toString('base64url')} },
        { filename:'private-cv.pdf', mimeType:'application/pdf', body:{attachmentId:'resume-file', size:123} }]
      return json(neutral)
    }
    if (id === 'cutoff') return json(message(id, { snippet: 'x'.repeat(256) + ' We would like to invite you to interview.' }))
    if (id === 'vanished') return json({}, 404)
    assert.ok(excluded.includes(id)); return json(message(id, { labelIds: ['UNREAD', id.toUpperCase()], snippet: undefined }))
  }
  const result = await f.sync(null, [], n => progress.push(n)), byId = Object.fromEntries(result.rows.map(r => [r.id, r]))
  assert.deepEqual(f.calls.slice(0, 4).map(r => r.path), ['/profile', '/messages', '/messages', '/history'])
  assert.deepEqual(f.calls.filter(r => r.format === 'metadata').map(r => r.id).sort(), ['sent','archived',...excluded,'vanished','neutral','cutoff','raced'].sort())
  assert.equal(result.historyId, END); assert.deepEqual(result.removed.sort(), [...excluded,'erased','vanished'].sort())
  assert.deepEqual(Object.keys(byId).sort(), ['archived','cutoff','neutral','raced','sent']); assert.ok(peak > 1 && peak <= 4)
  assert.deepEqual(progress, [4,8,10]); assert.equal(f.calls.filter(r => r.format === 'full').length, 1)
  assert.deepEqual(byId.sent, { id:'sent', threadId:'canopy-thread', date:1795770000000, sent:true, decision:'track', stage:'applied',
    reason:'sent-application', company:'Canopy Press', role:'Software Engineer', reference:'' })
  assert.equal(byId.archived.stage, 'acknowledged'); assert.equal(byId.archived.sent, false); assert.equal(byId.raced.stage, 'interview')
  assert.deepEqual(byId.neutral, { id:'neutral', threadId:'canopy-thread', date:null, sent:false, decision:'ignore', stage:null, reason:null, company:'', role:'', reference:'' })
  assert.equal(byId.cutoff.decision, 'ignore'); assert.doesNotMatch(JSON.stringify(result), /PRIVATE-|tracker\.invalid|@|snippet|payload|UNREAD|Bearer|cv\.pdf|resume-file/)
})

test('delta preserves the exact opaque cursor over multiple pages and resolves only the latest state for each changed ID', async t => {
  const f = fixture(t), start = '00009007199254740993'
  f.handle = ({ path, id, page, start: requested }) => {
    if (path === '/history') {
      assert.equal(requested, start)
      if (page === null) return json({ historyId: '9007199254740999', nextPageToken: TOKEN, history: [{ id:'9007199254740995',
        messages: ['terminal','restored'].map(ref), messagesAdded: [event('terminal')], messagesDeleted: [event('restored')], labelsAdded: [event('archived')] }] })
      assert.equal(page, TOKEN); return json({ historyId: END, history: [{ id: END, messages: [ref('generic'),ref('terminal')],
        labelsRemoved: [event('archived'),event('restored')], messagesDeleted: [event('terminal'),event('ambiguous')],
        messagesAdded: [event('ambiguous')], labelsAdded: [event('moved')] }] })
    }
    assert.ok(['archived','restored','generic','moved','ambiguous'].includes(id))
    return json(message(id, { labelIds: id === 'moved' ? ['TRASH'] : id === 'restored' ? ['SENT'] : [] }))
  }
  const result = await f.sync(start, ['unchanged','moved','terminal'])
  assert.equal(result.historyId, END); assert.equal(f.calls.length, 7); assert.deepEqual(result.removed.sort(), ['moved','terminal'])
  assert.deepEqual(result.rows.map(r => r.id).sort(), ['ambiguous','archived','generic','restored'])
  assert.equal(result.rows.find(r => r.id === 'restored').sent, true)
  f.handle = r => { assert.equal(r.path, '/history'); assert.equal(r.start, END); return json({ historyId: END }) }
  assert.deepEqual(await f.sync(result.historyId, ['unchanged']), { historyId: END, rows: [], removed: [] })
})

test('an expired history page discards partial changes, rebaselines once and reconciles even old tracked sources outside the search', async t => {
  const f = fixture(t), fresh = '9007199254740999', tracked = Object.freeze(['old-deleted','old-moved','old-updated','recent','recent'])
  f.handle = ({ path, id, start, page }) => {
    if (path === '/history' && start === START) return page === null ? json({ ...change('stale-partial'), nextPageToken: TOKEN }) : json({}, 404)
    if (path === '/profile') return json({ historyId: fresh })
    if (path === '/messages') return json({ messages: [ref('recent')] })
    if (path === '/history') { assert.equal(start, fresh); return json(change('new-during-list')) }
    if (id === 'old-deleted') return json({}, 404)
    if (id === 'old-moved') return json(message(id, { labelIds:['SPAM'], snippet:undefined }))
    if (id === 'old-updated') return json(message(id, { subject: 'Interview invitation', internalDate: '1550000000000', labelIds: [] }))
    assert.ok(['recent','new-during-list'].includes(id)); return json(message(id))
  }
  const result = await f.sync(START, tracked)
  assert.deepEqual(f.calls.slice(0,5).map(r => r.path), ['/history','/history','/profile','/messages','/history'])
  assert.equal(f.calls.length, 10); assert.equal(result.historyId, END); assert.deepEqual(result.removed, ['old-deleted','old-moved'])
  assert.deepEqual(result.rows.map(r => r.id).sort(), ['new-during-list','old-updated','recent'])
  assert.equal(result.rows[0].stage, 'interview'); assert.equal(result.rows[0].date, 1550000000000)
})

test('only history 404 requests a new baseline; permissions, throttling, server failures and an unusable fresh checkpoint never give partial success', async t => {
  const f = fixture(t)
  for (const status of [403,429,503]) {
    f.calls.length = 0; f.handle = () => json({}, status)
    await assert.rejects(f.sync(START), e => e instanceof GmailRequestError && e.status === status)
    assert.deepEqual(f.calls.map(r => r.path), ['/history'])
  }
  for (const failingPath of ['/profile','/messages','/history']) {
    f.calls.length = 0
    f.handle = r => r.path === failingPath ? json({}, 404) : r.path === '/profile' ? json({ historyId:START }) : json({})
    await assert.rejects(f.sync(), failingPath === '/history' ? /history expired/ : { status:404 })
    assert.equal(f.calls.filter(r => r.path === '/profile').length, 1)
    assert.equal(f.calls.at(-1).path, failingPath)
  }
  f.calls.length = 0
  f.handle = r => r.path === '/history' ? json(change('gone-during-preview','empty-preview')) : r.format === 'metadata'
    ? json(message(r.id, { snippet:undefined })) : r.id === 'gone-during-preview' ? json({},404) : json({ id:r.id })
  const result = await f.sync(START); assert.deepEqual(result.removed, ['gone-during-preview']); assert.equal(result.rows[0].decision, 'ignore')
  assert.ok(!f.calls.some(r => r.path === '/profile'))
  f.handle = r => r.page === TOKEN ? json({}, 503) : json({ ...change('never-hydrate'), nextPageToken:TOKEN })
  const count = f.calls.length; await assert.rejects(f.sync(START), { status:503 }); assert.equal(f.calls.length, count + 2)
})

test('malformed input, invalid response IDs/envelopes/labels and cyclic or oversized pages fail closed', async t => {
  const f = fixture(t)
  for (const start of [undefined, '', 123, '1e30', '1'.repeat(21), ' 23']) {
    await assert.rejects(collectJobChanges(A, start, [], new AbortController().signal), /history ID/)
  }
  for (const tracked of [null, ['../x'], new Array(1), Array(25_001).fill('x')]) await assert.rejects(f.sync(START, tracked))
  assert.deepEqual(f.calls, [])
  for (const bad of [null, [], {}, {historyId:3}, {historyId:'2'}, {historyId:END,history:null}, {historyId:END,history:[{}]},
    {historyId:END,history:[{id:END,labelsRemoved:[event('x')]},{id:'9007199254740999',messagesDeleted:[event('x')]}]},
    {historyId:START,history:[{id:END,messagesAdded:[event('x')]}]},
    {historyId:END,history:[{id:END,labelsRemoved:[{message:{id:'../x'}}]}]}, {historyId:END,history:[{id:END,messagesAdded:[{}]}]},
    {historyId:END,history:[{id:END,messagesDeleted:{}}]}, {historyId:END,history:[{id:END,messages:[null]}]}, {historyId:END,nextPageToken:42}]) {
    const before = f.calls.length; f.handle = () => json(bad)
    await assert.rejects(f.sync(START)); assert.equal(f.calls.length, before + 1)
  }
  for (const bad of [null, [], {error:{code:403}}, {unrecognized:[ref('x')]}, {messages:null}, {messages:[{id:''}]}, {messages:Array(101).fill(ref('x'))}, {nextPageToken:''}]) {
    f.handle = r => r.path === '/profile' ? json({historyId:START}) : json(bad)
    const before = f.calls.length; await assert.rejects(f.sync()); assert.equal(f.calls.length, before + 2)
  }
  for (const route of ['/messages','/history']) {
    let n = 0
    f.handle = r => r.path === '/profile' ? json({historyId:START}) : json({ ...(route === '/history' && {historyId:END}), nextPageToken: ['one','two','one'][n++] })
    await assert.rejects(f.sync(route === '/messages' ? null : START), /repeated a page token/); assert.equal(n, 3)
  }
  for (const bad of [null, message('other'), message('x',{threadId:'../wrong'}), message('x',{labelIds:[null]}), message('x',{snippet:9}),
    message('x',{internalDate:5}), message('x',{payload:[]}), message('x',{payload:{headers:[{name:'From'}]}})]) {
    f.handle = r => r.path === '/history' ? json(change('x')) : json(bad)
    await assert.rejects(f.sync(START))
  }
  for (const bad of [{ id:'other',snippet:'do not use' },{ id:'x',snippet:{} }]) {
    f.handle = r => r.path === '/history' ? json(change('x')) : r.format === 'metadata' ? json(message('x',{snippet:undefined})) : json(bad)
    await assert.rejects(f.sync(START), /invalid job sync data/)
  }
  for (const bad of [new Response('broken JSON'),new Response(new Uint8Array(256 * 1024 + 1))]) {
    f.handle = () => bad; await assert.rejects(f.sync(START), /unreadable|more data/)
  }
})

test('bounded scan exhaustion is an explicit error, not a truncated success or a checkpoint', async t => {
  const f = fixture(t); let pages = 0
  f.handle = () => json({ historyId: END, nextPageToken:String(++pages) })
  await assert.rejects(f.sync(START), /Too many Gmail pages/); assert.equal(pages, 500)
  f.calls.length = 0; f.handle = r => r.path === '/profile' ? json({ historyId:START }) : json({ messages:[ref('additional')] })
  await assert.rejects(f.sync(null, Array.from({length:25_000}, (_,i) => `tracked${i}`)), /Too many Gmail messages/)
  assert.deepEqual(f.calls.map(r => r.path), ['/profile','/messages'])
})

test('pinned A -> B -> A and external cancellation stop even a late response with the same bearer and opaque IDs', async t => {
  const f = fixture(t), ids = Array.from({length:9}, (_,i) => `m${i}`)
  const stopped = new AbortController(); stopped.abort()
  await assert.rejects(f.sync(null, [], undefined, stopped.signal), { name:'AbortError' })
  await assert.rejects(f.sync(null, [], undefined, undefined, B), /Inactive/); assert.deepEqual(f.calls, [])
  for (const cancel of [false,true]) {
    f.calls.length = 0
    const entered = deferred(), release = deferred(), controller = new AbortController(), progress = []
    f.handle = async r => {
      if (r.path === '/history') return json(change(...ids))
      entered.resolve(); await release.promise; return json(message(r.id,{snippet:undefined}))
    }
    const pending = f.sync(START, [], n => progress.push(n), controller.signal); await entered.promise
    if (cancel) controller.abort(); else { f.switchTo(B); f.switchTo(A) }
    assert.ok(f.calls.filter(r => r.id).every(r => r.signal.aborted)); release.resolve()
    await assert.rejects(pending, { name:'AbortError' }); assert.deepEqual(progress, [])
    assert.equal(f.calls.length, 5); assert.ok(f.calls.every(r => r.owner === A.id))
  }
  f.handle = r => r.path === '/history' ? json(change('only')) : json(message(r.id))
  await assert.rejects(f.sync(START, [], () => { f.switchTo(B); f.switchTo(A) }), { name:'AbortError' })
  f.switchTo(B)
  f.handle = r => r.path === '/history' ? json(change('only')) : json(message(r.id, { subject:'Application received: Software Engineer at Canopy Press', to:B.email }))
  const result = await f.sync(START, [], undefined, undefined, B)
  assert.equal(result.rows[0].stage,'acknowledged'); assert.equal(f.calls.at(-1).owner,B.id)
})

test('a failed message read aborts its in-flight siblings, never reads another batch and never publishes the new history cursor', async t => {
  const f = fixture(t), release = deferred(), progress = [], ids = ['first','bad','held','held2','never']
  f.handle = async r => {
    if (r.path === '/history') return json(change(...ids))
    if (r.id === 'bad') return json({}, 429)
    if (r.id === 'first') return json(message(r.id))
    await release.promise; return json(message(r.id, {snippet:undefined}))
  }
  try {
    await assert.rejects(f.sync(START, [], n => progress.push(n)), { status:429 })
    assert.ok(f.calls.filter(r => r.id).every(r => r.signal.aborted))
  } finally { release.resolve() }
  await new Promise(setImmediate)
  assert.deepEqual(f.calls.map(r => r.id).filter(Boolean), ids.slice(0,4)); assert.deepEqual(progress, [])
})

test('new request allowlist entries do not extend write routes or accept history parameters on other resources', async t => {
  const f = fixture(t)
  for (const [path,method] of [['/history','POST'],['/profile','PUT'],['/history/record','GET'],['/history?q=foo','GET'],
    ['/profile?startHistoryId=9','GET'],['/messages?startHistoryId=9','GET'],['/history?%24httpMethod=DELETE','GET']]) {
    await assert.rejects(gmailRequest(A,path,{method}),/Unsupported Gmail request/)
  }
  assert.deepEqual(f.calls,[])
})
