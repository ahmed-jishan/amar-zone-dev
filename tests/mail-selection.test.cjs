'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { webcrypto } = require('node:crypto')
const Module = require('node:module')
require('./register.cjs') // Isolated in-memory storage, never a browser profile.

const A = Object.freeze({ id: 'subject-a', email: 'a@example.test' }), B = Object.freeze({ id: 'subject-b', email: 'b@example.test' })
const GMAIL_BASE = 'https://mail.invalid/gmail/v1/users/me', authPath = require.resolve('@/lib/mail/gmailAuth')
let active, lease
function activate(account) { lease?.abort(); lease = new AbortController(); active = account }
const gmailAuth = {
  credential(expected) {
    if (!active || expected.id !== active.id || expected.email !== active.email) throw new Error('The Gmail account changed.')
    return `mock:${active.id}` // Intentionally reused across activations.
  },
  signalFor(expected) { this.credential(expected); return lease.signal },
  invalidate(token, activation) { if (activation === lease.signal && token === `mock:${active.id}`) activate(null) },
}
const fakeAuth = new Module(authPath)
fakeAuth.exports = { GMAIL_BASE, gmailAuth }; fakeAuth.loaded = true; require.cache[authPath] = fakeAuth
Object.defineProperty(globalThis, 'crypto', { configurable: true, value: webcrypto })
globalThis.fetch = () => assert.fail('Unexpected network request')
const app = require('@/lib/mail/gmailCleaner')
const opKey = (account, id) => `selfsync-gmail-op-v1:${encodeURIComponent(account.id)}:${id}`
const abortError = { name: 'AbortError' }
function deferred() { let resolve; const promise = new Promise(r => { resolve = r }); return { promise, resolve } }

function message(id, labelIds = ['INBOX', 'UNREAD', 'Label_keep']) {
  return { id, labelIds, historyId: '1', payload: { headers: [
    { name: 'From', value: `Sender <${id}@example.test>` }, { name: 'Subject', value: `Private sample ${id}` },
  ] } }
}
function fixture() {
  localStorage.clear(); activate(A)
  const a = new Map(), b = new Map()
  const f = { a, b, requests: [], writes: [], labels: 0, markerId: null, markers: {a: new Map(), b: new Map()}, hook: null, lockGate: null }
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { async request(name, options, job) {
    assert.equal(options.ifAvailable, true); if (f.lockGate) await f.lockGate(); return job({ name })
  } } } })
  globalThis.fetch = async (input, init) => {
    assert.ok(input.startsWith(GMAIL_BASE + '/')); assert.equal(init.cache, 'no-store'); assert.equal(init.redirect, 'error')
    const url = new URL(input), path = url.pathname.slice('/gmail/v1/users/me'.length), params = url.searchParams
    const token = new Headers(init.headers).get('Authorization'), owner = token === `Bearer mock:${A.id}` ? A : B
    assert.equal(token, `Bearer mock:${owner.id}`)
    const box = owner === A ? a : b, body = init.body && JSON.parse(init.body)
    const markers = owner === A ? f.markers.a : f.markers.b
    const request = { path, owner, body, params, method: init.method, signal: init.signal }
    f.requests.push(request)
    if (init.method === 'POST') f.writes.push(request)
    function respond(subset) {
      if (path === '/messages') {
        assert.equal(init.method, 'GET'); assert.ok(app.GMAIL_PRESETS.some(p => params.get('q')?.startsWith(p.query)))
        return Response.json({ messages: [...box.keys()].map(id => ({ id })) })
      }
      if (path === '/labels') {
        if (init.method === 'GET') return Response.json({labels: [...markers.values()]})
        assert.equal(init.method, 'POST'); assert.match(body.name, /^SelfSync-Recovery-/)
        assert.equal(body.labelListVisibility, 'labelHide'); assert.equal(body.messageListVisibility, 'hide')
        f.labels++
        const label = { id: f.markerId || `Label_recovery${f.labels}`, name: body.name, type: 'user' }
        markers.set(label.id, label)
        return Response.json({id:label.id})
      }
      if (path.startsWith('/labels/')) {
        assert.equal(init.method, 'GET')
        const label = markers.get(decodeURIComponent(path.slice('/labels/'.length)))
        return label ? Response.json(label) : new Response(null, {status:404})
      }
      if (path === '/messages/batchModify') {
        assert.equal(init.method, 'POST'); assert.ok(body.ids.length && body.ids.length <= 100)
        assert.equal(body.ids.length, new Set(body.ids).size)
        for (const id of subset ?? body.ids) {
          const row = box.get(id); assert.ok(row, 'batch targets only IDs in the authenticated mailbox')
          if (body.addLabelIds.includes('TRASH')) assert.ok(!row.labelIds.some(l => ['STARRED', 'IMPORTANT', 'SENT', 'DRAFT', 'TRASH'].includes(l)))
          else assert.ok(row.labelIds.includes('TRASH') && body.removeLabelIds.some(l => (markers.has(l) || l.startsWith('Label_')) && row.labelIds.includes(l)))
          row.labelIds = [...new Set([...row.labelIds, ...body.addLabelIds])].filter(l => !body.removeLabelIds.includes(l))
          row.historyId = String(Number(row.historyId) + 1)
        }
        return new Response(null, { status: 204 })
      }
      assert.equal(init.method, 'GET'); assert.match(path, /^\/messages\/[\w-]+$/)
      assert.ok(['metadata', 'minimal'].includes(params.get('format')))
      assert.doesNotMatch(params.get('fields'), /snippet|body|attachment|parts|raw/i)
      const fields = params.getAll('metadataHeaders'); assert.ok(fields.every(h => ['From', 'Subject'].includes(h)))
      const row = box.get(path.split('/').pop()); if (!row) return new Response(null, { status: 404 })
      return Response.json({ id: row.id, historyId: row.historyId, labelIds: row.labelIds,
        ...(fields.length && { payload: { headers: row.payload?.headers?.filter(h => !h || fields.includes(h.name)) } }) })
    }
    return f.hook?.(request, respond) ?? respond()
  }
  return f
}

test('thin Gmail label creation and an opaque ID support a single move and durable Undo', async () => {
  const f = fixture(); f.markerId = '98247361'; f.a.set('one', message('one')); f.a.set('other', message('other'))
  const preview = await app.previewGmailSelection(A, ['one'])
  const moved = await app.trashGmailMatches(preview)
  assert.equal(moved.moved,1); assert.equal(f.labels,1)
  assert.equal(f.markers.a.get(f.markerId).name,`SelfSync-Recovery-${preview.id}`)
  assert.ok(f.requests.some(r=>r.method==='GET' && r.path===`/labels/${f.markerId}`))
  assert.deepEqual(f.a.get('other'),message('other'))
  delete require.cache[require.resolve('@/lib/mail/gmailCleaner')]
  const fresh = require('@/lib/mail/gmailCleaner'); assert.equal(fresh.getGmailHistory(A)[0].canUndo,true)
  assert.equal((await fresh.continueGmailOperation(A,moved.id,'undo')).restored,1)
  assert.deepEqual([...f.a.get('one').labelIds].sort(),[...message('one').labelIds].sort())
})

test('sparse reads use the unique same-mailbox name/ID and never require a Label_ prefix or echoed type', async () => {
  const f = fixture(); f.markerId = 'mail.tag+41'; f.a.set('one',message('one')); f.a.set('two',message('two',['SPAM']))
  f.hook = (req, respond) => {
    if (req.path === '/labels' && req.method === 'POST') { respond(); delete f.markers.a.get(f.markerId).type; return Response.json({id:'', name:'', type:''}) }
    if (req.path === '/labels/mail.tag%2B41') return Response.json({id:f.markerId})
  }
  const op = await app.trashGmailMatches(await app.previewGmailSelection(A,['one','two']))
  assert.equal(op.moved,2); assert.equal(f.labels,1); assert.ok(f.requests.every(r => r.owner === A))
  assert.ok(f.requests.some(r=>r.path === '/labels/mail.tag%2B41'))
  assert.equal((await app.continueGmailOperation(A,op.id,'undo')).restored,2)
  assert.deepEqual(f.a.get('two').labelIds,['SPAM'])
})

test('lost label acknowledgement leaves messages untouched until the same operation can verify its existing marker', async () => {
  const f = fixture(); f.a.set('one',message('one')); f.markerId = '761'
  const preview = await app.previewGmailSelection(A,['one'])
  f.hook = (req, respond) => {
    if (req.path === '/labels' && req.method === 'POST') { respond(); throw new TypeError('Synthetic lost acknowledgement') }
    if (req.path === '/labels' && req.method === 'GET') return Response.json({labels:[]})
  }
  await assert.rejects(app.trashGmailMatches(preview), e => e instanceof app.GmailRecoveryLabelError && /পুনরুদ্ধার/.test(e.messageBn))
  assert.equal(f.labels,1); assert.deepEqual(f.writes.map(r=>r.path),['/labels']); assert.deepEqual(f.a.get('one'),message('one'))
  const [pending] = app.getGmailHistory(A); assert.equal(pending.ready,1); assert.equal(pending.moved,0)
  f.hook = null
  assert.equal((await app.continueGmailOperation(A,pending.id,'retry')).moved,1)
  assert.equal(f.labels,1); assert.deepEqual(f.writes.map(r=>r.path),['/labels','/messages/batchModify'])
})

test('conflicting creation is reconciled by exact name, never by a similarly named label or by posting again', async () => {
  const f = fixture(); f.a.set('one',message('one')); const preview = await app.previewGmailSelection(A,['one'])
  const name = `SelfSync-Recovery-${preview.id}`
  f.markers.a.set('151',{id:'151', name:name+'-older', type:'user'})
  f.hook = req => {
    if (req.path === '/labels' && req.method === 'POST') {
      f.markers.a.set('153',{id:'153',name,type:'USER'})
      return Response.json({}, {status:409})
    }
  }
  assert.equal((await app.trashGmailMatches(preview)).moved,1)
  assert.equal(f.writes.filter(r=>r.path==='/labels').length,1)
  assert.deepEqual(f.writes.find(r=>r.path==='/messages/batchModify').body.addLabelIds,['153','TRASH'])
})

test('ambiguous names, system IDs, contradictory readbacks and missing permissions never dispatch a message write', async () => {
  for (const failure of ['duplicate','different-id','different-name','system-type','reserved-id','missing','denied']) {
    const f = fixture(); f.markerId = 'readback.id'; f.a.set('m',message('m'))
    const preview = await app.previewGmailSelection(A,['m']), name = `SelfSync-Recovery-${preview.id}`
    f.hook = (req, respond) => {
      if (failure === 'duplicate' && req.method==='GET' && req.path==='/labels') return Response.json({labels:[{id:'x',name,type:'user'},{id:'y',name,type:'user'}]})
      if (failure === 'reserved-id' && req.method==='POST') return Response.json({id:'TRASH',name,type:'user'})
      if (failure === 'denied' && req.method==='POST') return Response.json({}, {status:403})
      if (failure === 'missing' && req.method==='POST') { respond(); f.markers.a.clear(); return Response.json({ id:f.markerId }) }
      if (req.path==='/labels/readback.id' && ['different-id','different-name','system-type'].includes(failure)) return Response.json({
        id:failure==='different-id' ? 'another.id' : f.markerId, name:failure==='different-name' ? name+'-other' : name, type:failure==='system-type' ? 'SYSTEM' : 'user',
      })
    }
    await assert.rejects(app.trashGmailMatches(preview), e=>e instanceof app.GmailRecoveryLabelError && (failure!=='denied' || /403/.test(e.messageBn)))
    assert.deepEqual(f.a.get('m'), message('m'), failure); assert.ok(!f.writes.some(r=>r.path==='/messages/batchModify'),failure)
  }
})

test('switch during label readback aborts; a deleted verified marker is never replaced during Undo', async () => {
  const f=fixture(); f.markerId='label.42'; f.a.set('one',message('one')); f.b.set('one',message('one'))
  const preview=await app.previewGmailSelection(A,['one'])
  f.hook = (req, respond) => { if (req.path==='/labels/label.42') { activate(B); activate(A); return respond() } }
  await assert.rejects(app.trashGmailMatches(preview),abortError); assert.equal(f.labels,1); assert.deepEqual(f.a.get('one'),message('one'))
  f.hook=null; assert.equal((await app.continueGmailOperation(A,preview.id,'retry')).moved,1)
  const before=f.writes.length; f.markers.a.clear()
  await assert.rejects(app.continueGmailOperation(A,preview.id,'undo'), app.GmailRecoveryLabelError)
  assert.equal(f.writes.length,before); assert.ok(f.a.get('one').labelIds.includes('TRASH')); assert.deepEqual(f.b.get('one'),message('one'))
})

test('a previously failed v1 operation without a marker can be retried without reselecting mail', async () => {
  const f=fixture(), id='old-unverified-operation'; f.markerId='new.label'; f.a.set('one',message('one'))
  localStorage.setItem(opKey(A,id),JSON.stringify({version:1,id,account:A,presetId:'selection',created:1,marker:null,undo:false,
    entries:[{id:'one',historyId:'1',inbox:true,spam:false,state:'ready'}]}))
  assert.equal((await app.continueGmailOperation(A,id,'retry')).moved,1)
  assert.equal(JSON.parse(localStorage.getItem(opKey(A,id))).markerName,`SelfSync-Recovery-${id}`)
  assert.equal((await app.continueGmailOperation(A,id,'undo')).restored,1)
})

test('manual review reads exact IDs without a query; the confirmed batch skips changed, protected and unknown mail and accurately restores mixed locations', async () => {
  const f = fixture(), before = ['STARRED', 'IMPORTANT', 'SENT', 'DRAFT', 'TRASH'], after = before.map(l => `new-${l}`)
  const survivors = ['inbox', 'archive', 'spam'], changed = ['new-sender', 'new-rule', 'new-history', 'new-location', 'new-labels']
  for (const id of [...survivors, ...after, ...changed, 'unknown', 'ambiguous', 'legacy-rule', 'bad-headers', 'gone', 'outside']) f.a.set(id, message(id))
  for (const l of before) f.a.set(l, message(l, [l]))
  f.a.get('archive').labelIds = ['Label_keep']; f.a.get('spam').labelIds = ['SPAM', 'UNREAD', 'Label_keep']
  f.a.get('unknown').payload.headers = []; f.a.get('bad-headers').payload.headers = [null]
  f.a.get('ambiguous').payload.headers.push({ name: 'From', value: 'other@example.test' })
  localStorage.setItem('selfsync-gmail-protected-senders', '["legacy-rule@example.test"]')
  f.b.set('b-only', message('b-only')); f.b.set('inbox', message('inbox'))
  const ids = [...f.a.keys()].filter(id => id !== 'outside').concat('b-only', 'inbox'), input = [...ids]
  const preview = await app.previewGmailSelection(A, input)
  assert.equal(preview.presetId, 'selection'); assert.equal(preview.query, ''); assert.equal(preview.scanned, new Set(ids).size)
  assert.deepEqual(preview.entries.map(e => e.id), [...survivors, ...after, ...changed, 'gone'])
  assert.equal(preview.samples.length, 5); assert.deepEqual(preview.account, A)
  for (const value of [preview, preview.entries, preview.entries[0], preview.samples, preview.samples[0], preview.account]) assert.ok(Object.isFrozen(value))
  assert.deepEqual(f.requests.map(r => r.path), [...new Set(ids)].map(id => `/messages/${id}`)); assert.equal(f.writes.length, 0)
  input.push('outside'); f.a.set('late', message('late'))
  after.forEach((id, i) => f.a.get(id).labelIds.push(before[i])) // Recheck flags even if historyId is inconsistent.
  f.a.get('new-sender').payload.headers = []; f.a.get('new-history').historyId = '2'; f.a.get('new-location').labelIds = ['SPAM']
  delete f.a.get('new-labels').labelIds; f.a.delete('gone'); await app.setProtectedSender(A, 'new-rule@example.test', true)
  const original = survivors.map(id => [...f.a.get(id).labelIds].sort())
  const op = await app.trashGmailMatches(preview)
  assert.deepEqual([op.total, op.moved, op.skipped, op.changed], [survivors.length + after.length + changed.length + 1, 3, after.length + changed.length, 1])
  assert.deepEqual(f.writes.map(w => w.path), ['/labels', '/messages/batchModify']); assert.deepEqual(f.writes[1].body.ids, survivors)
  assert.doesNotMatch(localStorage.getItem(opKey(A, op.id)), /Private sample|@example\.test>|mock:|payload|subject"/)
  f.a.get('spam').labelIds.push('Label_addedLater'); original[2].push('Label_addedLater'); original[2].sort()
  const undone = await app.continueGmailOperation(A, op.id, 'undo')
  assert.equal(undone.restored, 3); assert.equal(undone.uncertain, 0)
  survivors.forEach((id, i) => assert.deepEqual(f.a.get(id).labelIds.sort(), original[i], id))
  assert.deepEqual(f.b.get('inbox'), message('inbox')); assert.ok(f.requests.every(r => r.owner === A && r.path !== '/messages'))
})

test('manual review rejects queries, invalid or oversized selections, mismatched metadata, forged previews and a different active mailbox', async () => {
  const f = fixture(); f.a.set('m1', message('m1')); f.b.set('m1', message('m1'))
  for (const ids of ['in:spam', ['m1', '../m2'], ['in:spam'], [null], [''], Array.from({ length: 2001 }, (_, i) => `m${i}`)]) {
    await assert.rejects(app.previewGmailSelection(A, ids), /select|invalid|2000/i)
  }
  await assert.rejects(app.previewGmail(A, 'selection'), /Unknown mail preset/)
  assert.equal(f.requests.length, 0); assert.equal(localStorage.length, 0)
  const empty = await app.previewGmailSelection(A, []); assert.equal(empty.entries.length, 0)
  await assert.rejects(app.trashGmailMatches(empty), /nonempty/)
  f.a.get('m1').id = 'm2'; await assert.rejects(app.previewGmailSelection(A, ['m1']), /inconsistent message IDs/); f.a.get('m1').id = 'm1'
  const snapshot = await app.previewGmailSelection(A, ['m1'])
  activate(B); const requests = f.requests.length
  for (const account of [A, { id: B.id, email: A.email }]) await assert.rejects(app.previewGmailSelection(account, ['m1']), /account changed/)
  await assert.rejects(app.trashGmailMatches(snapshot), /account changed/)
  await assert.rejects(app.trashGmailMatches({ ...snapshot, account: B }), /frozen preview/)
  assert.equal(f.requests.length, requests); assert.deepEqual(app.getGmailHistory(B), []); assert.equal(f.writes.length, 0)
  activate(A); await assert.rejects(app.trashGmailMatches(snapshot), /earlier mailbox session/)
  assert.equal(f.requests.length, requests); assert.deepEqual(app.getGmailHistory(A), [])
})

test('a shipped v1 journal needs no migration; it survives disconnect and restores only the original mailbox and marked IDs after a reload', async () => {
  const f = fixture(), id = 'shipped-cleanup', marker = 'Label_oldRecovery'
  const op = { version: 1, id, account: A, presetId: 'large-10m', created: 1700000000000, marker, undo: false,
    entries: ['old-inbox', 'old-archive', 'manual-trash'].map((id, i) => ({ id, historyId: '7', inbox: i === 0, spam: false, state: 'moved' })) }
  for (const entry of op.entries) {
    f.a.set(entry.id, message(entry.id, ['TRASH', 'Label_personal', ...(entry.id !== 'manual-trash' ? [marker] : [])]))
    f.b.set(entry.id, message(entry.id, ['TRASH', marker]))
  }
  const key = opKey(A, id), raw = JSON.stringify(op); localStorage.setItem(key, raw)
  activate(null); assert.throws(() => app.getGmailHistory(A), /account changed/); assert.equal(localStorage.getItem(key), raw)
  activate(B); assert.deepEqual(app.getGmailHistory(B), []); await assert.rejects(app.continueGmailOperation(B, id, 'undo'), /No cleanup history/)
  delete require.cache[require.resolve('@/lib/mail/gmailCleaner')]
  const fresh = require('@/lib/mail/gmailCleaner'); activate(A)
  const [saved] = fresh.getGmailHistory(A); assert.equal(saved.title, 'Over 10 MB'); assert.equal(saved.moved, 3); assert.equal(localStorage.getItem(key), raw)
  const restored = await fresh.continueGmailOperation(A, id, 'undo')
  assert.equal(restored.restored, 2); assert.equal(restored.changed, 1)
  assert.deepEqual(f.a.get('old-inbox').labelIds.sort(), ['INBOX', 'Label_personal'])
  assert.deepEqual(f.a.get('old-archive').labelIds, ['Label_personal']); assert.ok(f.a.get('manual-trash').labelIds.includes('TRASH'))
  assert.ok(f.requests.every(r => r.owner === A)); assert.equal(f.labels, 0)
})

test('every locked job pins its activation before waiting, including local protection edits, fresh confirmation, retry and Undo', async () => {
  const f = fixture(); f.a.set('m1', message('m1'))
  const reviewed = await app.previewGmailSelection(A, ['m1']), op = await app.trashGmailMatches(reviewed)
  const key = opKey(A, op.id), raw = localStorage.getItem(key), count = f.requests.length
  for (const start of [() => app.setProtectedSender(A, 'a@example.test', true), () => app.trashGmailMatches(reviewed),
    () => app.continueGmailOperation(A, op.id, 'retry'), () => app.continueGmailOperation(A, op.id, 'undo')]) {
    const entered = deferred(), grant = deferred(); f.lockGate = () => { entered.resolve(); return grant.promise }
    const work = start(); await entered.promise; activate(B); activate(A); grant.resolve()
    await assert.rejects(work, abortError)
    assert.equal(f.requests.length, count); assert.equal(localStorage.getItem(key), raw); assert.deepEqual(app.getProtectedSenders(A), [])
  }
})

test('A -> B -> A rejects a stale preset/selection response and a scheduled metadata retry, even when fetch ignores abort', async () => {
  const f = fixture(); f.a.set('m1', message('m1'))
  for (const start of [() => app.previewGmail(A, 'spam'), () => app.previewGmailSelection(A, ['m1'])]) {
    const entered = deferred(), release = deferred()
    f.hook = async (request, respond) => { entered.resolve(request); await release.promise; return respond() }
    const work = start(), request = await entered.promise; activate(B); activate(A); assert.equal(request.signal.aborted, true); release.resolve()
    await assert.rejects(work, abortError)
  }
  const before = f.requests.length
  f.hook = () => new Response(null, { status: 429, headers: { 'Retry-After': '0' } })
  await assert.rejects(app.previewGmailSelection(A, ['m1'], { onProgress(p) {
    if (p.phase.includes('retry')) { activate(B); activate(A) }
  } }), abortError)
  assert.equal(f.requests.length, before + 1); assert.equal(f.writes.length, 0); assert.equal(localStorage.length, 0)
})

test('switching during the final metadata recheck cannot dispatch a write after switching back', async () => {
  const f = fixture(); f.a.set('m1', message('m1')); const preview = await app.previewGmailSelection(A, ['m1'])
  f.hook = ({ path }) => { if (path === '/messages/m1') { activate(B); activate(A) } }
  await assert.rejects(app.trashGmailMatches(preview), abortError)
  assert.deepEqual(f.writes.map(w => w.path), ['/labels']); assert.deepEqual(f.a.get('m1'), message('m1'))
  const [item] = app.getGmailHistory(A); assert.equal(item.ready, 1); assert.equal(item.moved, 0); assert.equal(item.uncertain, 0)
  f.hook = null; assert.equal((await app.continueGmailOperation(A, item.id, 'retry')).moved, 1)
})

test('a partial in-flight write is journaled as unknown across A -> B -> A; fresh Undo restores only proven moves, including Spam', async () => {
  const f = fixture(), ids = Array.from({ length: 101 }, (_, i) => `m${i}`)
  ids.forEach((id, i) => f.a.set(id, message(id, i % 2 ? ['SPAM', 'Label_keep'] : ['INBOX', 'Label_keep'])))
  const preview = await app.previewGmailSelection(A, ids), key = opKey(A, preview.id)
  f.hook = ({ path, body }, respond) => {
    if (path !== '/messages/batchModify') return
    assert.equal(JSON.parse(localStorage.getItem(key)).entries.filter(e => e.state === 'moving').length, 100)
    activate(B); activate(A)
    return respond(body.ids.slice(0, 2)) // The old request reaches Gmail, not the new mailbox.
  }
  await assert.rejects(app.trashGmailMatches(preview), abortError)
  assert.equal(f.requests.at(-1).path, '/messages/batchModify'); assert.equal(f.writes.length, 2)
  const [item] = app.getGmailHistory(A); assert.deepEqual([item.ready, item.moved, item.uncertain], [1, 0, 100])
  f.hook = null; const result = await app.continueGmailOperation(A, item.id, 'undo')
  assert.deepEqual([result.restored, result.uncertain, result.skipped, result.canRetry], [2, 98, 1, false])
  assert.deepEqual(f.a.get('m0').labelIds.sort(), ['INBOX', 'Label_keep']); assert.deepEqual(f.a.get('m1').labelIds.sort(), ['Label_keep', 'SPAM'])
  assert.deepEqual(f.writes.slice(2).flatMap(w => w.body.ids).sort(), ['m0', 'm1']); assert.ok(f.requests.every(r => r.owner === A))
})

test('a stale 401 write acknowledgement cannot invalidate a reactivated, token-identical mailbox', async () => {
  const f = fixture(); f.a.set('m1', message('m1')); const preview = await app.previewGmailSelection(A, ['m1'])
  f.hook = ({ path }) => {
    if (path === '/messages/batchModify') { activate(B); activate(A); return new Response(null, { status: 401 }) }
  }
  await assert.rejects(app.trashGmailMatches(preview)); assert.equal(gmailAuth.credential(A), 'mock:subject-a')
  assert.equal(app.getGmailHistory(A)[0].uncertain, 1); assert.equal(f.requests.at(-1).path, '/messages/batchModify')
})

test('a missing pre-write checkpoint blocks the batch even when device storage silently refuses a write', async t => {
  const f = fixture(); f.a.set('m1', message('m1')); const preview = await app.previewGmailSelection(A, ['m1'])
  const save = localStorage.setItem.bind(localStorage)
  t.mock.method(localStorage, 'setItem', (key, raw) => { if (!JSON.parse(raw).entries.some(e => e.state === 'moving')) save(key, raw) })
  await assert.rejects(app.trashGmailMatches(preview), /Cannot save Undo history/)
  assert.deepEqual(f.writes.map(w => w.path), ['/labels']); assert.deepEqual(f.a.get('m1'), message('m1')); assert.equal(app.getGmailHistory(A)[0].ready, 1)
})

test('protecting a sender after a lost response prevents retries but preserves Undo for a delayed commit', async () => {
  const f = fixture(); f.a.set('late', message('late', ['SPAM', 'Label_keep']))
  const preview = await app.previewGmailSelection(A, ['late']); let commit
  f.hook = ({ path }, respond) => {
    if (path === '/messages/batchModify') { commit = respond; throw new TypeError('Lost acknowledgement') }
  }
  await assert.rejects(app.trashGmailMatches(preview), /Lost acknowledgement/); f.hook = null
  await app.setProtectedSender(A, 'late@example.test', true)
  const retried = await app.continueGmailOperation(A, preview.id, 'retry')
  assert.deepEqual([retried.uncertain, retried.moved, retried.skipped], [1, 0, 0]); assert.equal(f.writes.length, 2)
  commit(); const recovered = await app.continueGmailOperation(A, preview.id, 'undo')
  assert.equal(recovered.restored, 1); assert.equal(recovered.uncertain, 0); assert.deepEqual(f.a.get('late').labelIds.sort(), ['Label_keep', 'SPAM'])
})

test('device-wide rules stay read-only, mailbox rules stay separate and an unpersisted protection edit is not reported as saved', async t => {
  fixture(); localStorage.setItem('selfsync-gmail-protected-senders', '["Old@Example.Test"]')
  await app.setProtectedSender(A, 'new@example.test', true)
  assert.deepEqual(app.getProtectedSenderRules(A), [ { address: 'new@example.test', deviceWide: false }, { address: 'old@example.test', deviceWide: true } ])
  await assert.rejects(app.setProtectedSender(A, 'old@example.test', false), /earlier device-wide rule/)
  activate(B); assert.deepEqual(app.getProtectedSenders(B), ['old@example.test'])
  t.mock.method(localStorage, 'setItem', () => {}); await assert.rejects(app.setProtectedSender(B, 'other@example.test', true), /Could not save/)
  assert.deepEqual(app.getProtectedSenders(B), ['old@example.test']); activate(A); assert.deepEqual(app.getProtectedSenders(A), ['new@example.test', 'old@example.test'])
})

test('desk renders separate preset/manual modes in both languages, without fetching mail or offering an unreviewed move', () => {
  const f = fixture(), css = require.resolve('@/features/mail/triage.css')
  require.cache[css] = new Module(css); require.cache[css].loaded = true // The Node renderer does not load stylesheets.
  const { createElement } = require('react'), { renderToStaticMarkup } = require('react-dom/server'), Desk = require('@/features/mail/TriagePanel').default
  for (const bn of [false, true]) {
    const render = selection => renderToStaticMarkup(createElement(Desk, { account: A, bn, selection, onRefresh() {}, onBack() {} }))
    const preset = render(undefined), selection = render(['m1', 'm1', 'm2']), empty = render([])
    assert.equal((preset.match(/type="radio"/g) || []).length, 5); assert.doesNotMatch(selection, /type="radio"/); assert.doesNotMatch(empty, /type="radio"/)
    assert.match(selection, bn ? /২টি বাছাই করা/ : /2 selected/); assert.match(empty, bn ? /০টি বাছাই করা/ : /0 selected/)
    assert.match(selection, bn ? /২,০০০টি আইডি/ : /2,000 IDs/); assert.match(selection, /a@example.test/)
    assert.doesNotMatch(selection, /Confirm move to Trash|ট্র্যাশে সরানো নিশ্চিত করুন/); assert.match(selection, bn ? /পুনরুদ্ধার খাতা/ : /Recovery ledger/)
  }
  assert.equal(f.requests.length, 0); assert.equal(localStorage.length, 0)
})
