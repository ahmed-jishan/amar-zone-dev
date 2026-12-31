'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
require('./register.cjs')

// Real auth, transport and actions against a small fictional Gmail. No network.
const client = '100000000001-mailactions.apps.googleusercontent.com'
process.env.NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID = client
process.env.NEXT_PUBLIC_GOOGLE_ANDROID_CLIENT_ID = ''
test.mock.method(require('@/lib/sync/googleProject.cjs'), 'clientId', (value, platform) => platform === 'web' && value === client ? client : '')
const { gmailAuth: auth, GMAIL_BASE } = require('@/lib/mail/gmailAuth')
const { gmailRequest } = require('@/lib/mail/gmailRequest')
const { changeMany, deleteForever, listTrash } = require('@/lib/mail/mailActions')
const { mailAddress } = require('@/features/mail/mailFormat')
const MODIFY = 'https://www.googleapis.com/auth/gmail.modify', FULL = 'https://mail.google.com/'

async function fixture(t, mail) {
  const f = { mail: new Map(Object.entries(mail)), scopes: [], writes: [], reads: 0, reply: null, granted: null }
  globalThis.window = { google: { accounts: { oauth2: { initTokenClient(options) {
    const asked = options.scope.split(' ').at(-1); f.scopes.push(asked)
    return { requestAccessToken: () => options.callback({ access_token: `t-${f.scopes.length}`, expires_in: 3600, scope: `openid email ${f.granted ?? asked}` }) }
  } } } } }
  t.mock.method(globalThis, 'fetch', async (input, init = {}) => {
    const url = new URL(input)
    if (url.pathname.endsWith('/userinfo')) return Response.json({ sub: 'sub-a', email: 'a@example.test', email_verified: true })
    if (url.pathname.endsWith('/profile')) return Response.json({ emailAddress: 'a@example.test' })
    const path = url.pathname.slice(new URL(GMAIL_BASE).pathname.length)
    if (init.method === 'POST') {
      const body = JSON.parse(init.body); f.writes.push([path, body])
      const early = f.reply?.(path, body); if (early) return early
      for (const id of body.ids) {
        if (path === '/messages/batchDelete') f.mail.delete(id)
        else f.mail.set(id, [...new Set([...f.mail.get(id).filter(l => !body.removeLabelIds.includes(l)), ...body.addLabelIds])])
      }
      return f.lost?.() ?? new Response(null, { status: path === '/messages/batchDelete' ? 204 : 200 })
    }
    f.reads++
    if (path === '/messages') {
      const ids = [...f.mail].filter(([, l]) => l.includes('TRASH')).map(([id]) => ({ id })), at = Number(url.searchParams.get('pageToken') || 0)
      return Response.json({ messages: ids.slice(at, at + 2), ...(ids.length > at + 2 && { nextPageToken: String(at + 2) }) })
    }
    const id = path.split('/').pop()
    return f.mail.has(id) ? Response.json({ id, labelIds: f.mail.get(id) }) : Response.json({}, { status: 404 })
  })
  f.a = await auth.connect()
  f.rows = ids => ids.map(id => ({ id, labelIds: f.mail.get(id) }))
  t.after(() => { auth.disconnect(f.a.id); delete globalThis.window })
  return f
}

test('mail actions: deleting and undoing a mixed selection returns every message to its own folder', async t => {
  const f = await fixture(t, { in: ['INBOX', 'UNREAD', 'Label_x'], sp: ['SPAM'], sent: ['SENT', 'STARRED'], draft: ['DRAFT'], other: ['INBOX'] })
  const before = structuredClone([...f.mail]), rows = f.rows(['in', 'sp', 'sent', 'draft'])
  const moved = await changeMany(f.a, [...rows, rows[0]], 'trash')
  assert.deepEqual(moved.done, ['in', 'sp', 'sent']); assert.deepEqual(moved.failed, ['draft'])
  assert.deepEqual(f.writes, [['/messages/batchModify', { ids: ['in', 'sp', 'sent'], addLabelIds: ['TRASH'], removeLabelIds: ['INBOX', 'SPAM'] }]])
  const back = await changeMany(f.a, rows.slice(0, 3), 'undoTrash')
  assert.deepEqual(back.failed, [])
  const sorted = entries => entries.map(([id, l]) => [id, [...l].sort()])
  assert.deepEqual(sorted([...f.mail]), sorted(before))
})

test('mail actions: restoring returns received mail to Inbox and never puts sent mail there', async t => {
  const f = await fixture(t, { got: ['TRASH'], sent: ['TRASH', 'SENT'] })
  assert.deepEqual((await changeMany(f.a, f.rows(['got', 'sent']), 'restore')).failed, [])
  assert.deepEqual([...f.mail], [['got', ['INBOX']], ['sent', ['SENT']]])
})

test('mail actions: large selections are batched; refused batches stop later ones; unverified changes are not reported as done', async t => {
  const ids = Array.from({ length: 230 }, (_, i) => `m${i}`), f = await fixture(t, Object.fromEntries(ids.map(id => [id, ['INBOX']])))
  f.reply = () => f.writes.length === 2 ? Response.json({}, { status: 403 }) : null
  const result = await changeMany(f.a, f.rows(ids), 'trash')
  assert.deepEqual(f.writes.map(([, b]) => b.ids.length), [100, 100]); assert.equal(result.done.length, 100); assert.equal(result.failed.length, 130)
  assert.match(result.error.message, /403/)
  f.reply = () => new Response(null, { status: 200 })
  const ignored = await changeMany(f.a, f.rows(['m200']), 'archive')
  assert.deepEqual(ignored.done, []); assert.deepEqual(ignored.failed, ['m200'])
})

test('mail actions: a lost reply is settled by reading labels, never by sending the change again', async t => {
  const f = await fixture(t, { a: ['INBOX'] }); f.lost = () => Response.json({}, { status: 503 })
  assert.deepEqual((await changeMany(f.a, f.rows(['a']), 'trash')).done, ['a']); assert.equal(f.writes.length, 1)
})

test('mail actions: permanent deletion needs its own grant, touches only current Trash and survives reconnecting', async t => {
  const f = await fixture(t, { x: ['TRASH'], back: ['INBOX'], y: ['TRASH'] })
  assert.deepEqual(f.scopes, [MODIFY]); assert.equal(auth.canDeleteForever(f.a), false)
  await assert.rejects(deleteForever(f.a, ['x']), /permission/)
  await assert.rejects(gmailRequest(f.a, '/messages/batchDelete', { method: 'POST', body: { ids: ['x'] } }), /Unsupported Gmail/)
  const epoch = auth.snapshot().epoch; f.granted = MODIFY
  await assert.rejects(auth.connect(f.a, { permanentDelete: true }), /not granted/)
  assert.equal(auth.snapshot().epoch, epoch); assert.equal(auth.canDeleteForever(f.a), false); assert.deepEqual(f.writes, [])
  f.granted = null; await auth.connect(f.a, { permanentDelete: true })
  const result = await deleteForever(f.a, ['x', 'back', 'missing', 'x'])
  assert.deepEqual(f.writes, [['/messages/batchDelete', { ids: ['x'] }]])
  assert.deepEqual([...result.done].sort(), ['missing', 'x']); assert.deepEqual(result.kept, ['back']); assert.deepEqual(result.failed, [])
  assert.deepEqual([...f.mail.keys()], ['back', 'y'])
  await auth.connect(f.a); assert.equal(f.scopes.at(-1), FULL)
  auth.disconnect(f.a.id); await auth.connect(); assert.equal(f.scopes.at(-1), MODIFY, 'Forgetting the account forgets the wider access')
})

test('mail actions: a failed permanent deletion reports what is really left', async t => {
  const f = await fixture(t, { x: ['TRASH'], y: ['TRASH'] }); await auth.connect(f.a, { permanentDelete: true })
  f.reply = () => { f.mail.delete('x'); return Response.json({}, { status: 500 }) }
  const result = await deleteForever(f.a, ['x', 'y'])
  assert.deepEqual(result.done, ['x']); assert.deepEqual(result.failed, ['y']); assert.ok(result.error); assert.equal(f.writes.length, 1)
})

test('mail actions: Trash is counted across pages; a mailbox switch stops work before the next request', async t => {
  const f = await fixture(t, { a: ['TRASH'], b: ['INBOX'], c: ['TRASH'], d: ['TRASH'] })
  assert.deepEqual(await listTrash(f.a), { ids: ['a', 'c', 'd'], more: false })
  f.reply = () => { auth.invalidate(auth.credential(f.a)); return null }
  await assert.rejects(changeMany(f.a, f.rows(['b']), 'trash')); assert.equal(f.writes.length, 1)
})

test('mail format: a protected sender is matched by exact address, never by display name', () => {
  assert.equal(mailAddress('Boss <Boss@Example.test>'), 'boss@example.test'); assert.equal(mailAddress('a@example.test'), 'a@example.test')
  for (const from of ['', 'boss@example.test <', 'a@example.test, b@example.test', 'Name']) assert.equal(mailAddress(from), '')
})
