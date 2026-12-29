'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { webcrypto } = require('node:crypto')
const core = require('@capacitor/core'), { Capacitor } = core

// Nothing in this file may fall back to the machine's OAuth config, real storage or network.
require('./register.cjs')
globalThis.fetch = async () => assert.fail('Unstubbed network request')
Object.defineProperty(globalThis, 'crypto', { configurable: true, value: webcrypto })
const DRIVE = 'https://www.googleapis.com/auth/drive.appdata', MAIL = 'https://www.googleapis.com/auth/gmail.modify'
const EMAIL = 'https://www.googleapis.com/auth/userinfo.email'
const CLIENTS = { web: '100000000001-fictionalweb.apps.googleusercontent.com', android: '100000000001-fictionalandroid.apps.googleusercontent.com' }
const project = require('@/lib/sync/googleProject.cjs')
const validateClient = project.clientId
const testRegistration = { targetProject: { id: 'fixture', number: '100000000001' }, web: {clientId: CLIENTS.web}, android: { clientId: CLIENTS.android } }
const clientFixture = test.mock.method(project, 'clientId', (value, platform) => validateClient(value, platform, testRegistration))
test.after(() => clientFixture.mock.restore())
const modules = ['@/lib/mail/gmailCleaner', '@/lib/mail/gmailAuth', '@/lib/sync/gdrive-auth']
function reload(configured = true) {
  const ids = configured === true ? CLIENTS : configured || {}
  process.env.NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID = ids.web || ''
  process.env.NEXT_PUBLIC_GOOGLE_ANDROID_CLIENT_ID = ids.android || ''
  for (const path of modules) delete require.cache[require.resolve(path)]
  return Object.assign({}, ...modules.map(path => require(path)))
}
const json = (data, status = 200, headers) => Response.json(data, { status, headers })
const sorted = labels => [...labels].sort()
function onlyRoster(...accounts) {
  assert.equal(localStorage.length, 1)
  assert.deepEqual(JSON.parse(localStorage.getItem('selfsync-gmail-accounts-v1')), accounts)
}
function row(n, labels = n % 2 ? ['INBOX', 'UNREAD', 'Label_personal'] : ['UNREAD', 'Label_personal']) {
  return { id: `m${n}`, labels: new Set(labels), version: 1, from: `Synthetic Sender <sender${n}@example.test>`, subject: `Synthetic subject ${n}` }
}

function fixture(count = 0, configured = true) {
  localStorage.clear()
  const f = {
    owner: 'a', deny: false, grants: [], requests: 0, lists: 0, labelWrites: 0, batches: [], rateLimit: false,
    boxes: { a: new Map(), b: new Map() }, markers: { a: new Map(), b: new Map() }, hook: null,
  }
  for (let n = 1; n <= count; n++) f.boxes.a.set(`m${n}`, row(n))
  const google = { accounts: { oauth2: { initTokenClient(config) {
    f.grants.push(config)
    const purpose = config.scope.includes(MAIL) ? 'mail' : 'drive'
    return { requestAccessToken() {
      config.callback(f.deny && purpose === 'mail' ? { access_token: 'not-a-mail-grant', expires_in: 3600, scope: 'openid email' }
        : { access_token: `fixture:${purpose}:${f.owner}`, expires_in: 3600, scope: config.scope })
    } }
  } } } }
  globalThis.window = { google }
  const held = new Set()
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { async request(name, options, callback) {
    assert.equal(options.ifAvailable, true)
    if (held.has(name)) return callback(null)
    held.add(name)
    try { return await callback({ name }) } finally { held.delete(name) }
  } } } })

  globalThis.fetch = async (input, init = {}) => {
    f.requests++
    const url = new URL(input)
    const token = new Headers(init.headers).get('Authorization')
    assert.match(token, /^Bearer fixture:(mail|drive):[ab]$/)
    const [, kind, owner] = token.split(':')
    const email = `${owner}@example.test`, messages = f.boxes[owner]
    if (url.origin === 'https://www.googleapis.com' && url.pathname === '/oauth2/v3/userinfo') {
      assert.equal(init.cache, 'no-store')
      return json({ sub: `google-sub-${owner}`, email, email_verified: !f.unverified, name: 'Fixture' })
    }
    if (url.origin === 'https://www.googleapis.com' && url.pathname === '/drive/v3/files') {
      assert.equal(kind, 'drive'); assert.equal(url.searchParams.get('spaces'), 'appDataFolder')
      return json({ files: [] })
    }
    if (url.origin === 'https://www.googleapis.com' && url.pathname === '/upload/drive/v3/files') {
      assert.equal(kind, 'drive'); assert.equal(init.method, 'POST')
      assert.equal(url.searchParams.get('uploadType'), 'multipart')
      const contentType = new Headers(init.headers).get('Content-Type')
      assert.match(contentType, /^multipart\/related; boundary=selfsync-[a-f0-9-]+$/)
      const boundary = contentType.split('boundary=')[1]
      const [metadata, media, end] = init.body.split(`--${boundary}`).slice(1)
      assert.match(metadata, /Content-Type: application\/json; charset=UTF-8\r\n\r\n/)
      const data = JSON.parse(metadata.split('\r\n\r\n')[1])
      assert.deepEqual(data.parents, ['appDataFolder'])
      assert.equal(data.name, 'selfsync-backup-fixture.json')
      assert.equal(JSON.parse(media.split('\r\n\r\n')[1]).data, 'fixture')
      assert.equal(end, '--\r\n')
      return json({ id: 'fixture-drive-file', name: data.name })
    }
    assert.equal(url.origin, 'https://gmail.googleapis.com')
    assert.equal(kind, 'mail', 'Gmail cannot consume a Drive token')
    assert.match(url.pathname, /^\/gmail\/v1\/users\/me\//)
    const path = url.pathname.slice('/gmail/v1/users/me'.length)
    if (path === '/profile') {
      assert.equal(init.cache, 'no-store'); assert.equal(url.searchParams.get('fields'), 'emailAddress')
      return f.profile ? f.profile(email) : json({ emailAddress: email })
    }
    if (path === '/messages') {
      f.lists++
      assert.equal(init.method, 'GET'); assert.equal(url.searchParams.get('fields'), 'messages(id),nextPageToken')
      assert.ok(Number(url.searchParams.get('maxResults')) <= 500)
      assert.match(url.searchParams.get('q'), /-is:starred -is:important -in:trash/)
      if (url.searchParams.get('q').startsWith('in:spam')) assert.equal(url.searchParams.get('includeSpamTrash'), 'true')
      if (f.rateLimit) { f.rateLimit = false; return json({}, 429, { 'Retry-After': '0' }) }
      const ids = [...messages.keys()], start = Number(url.searchParams.get('pageToken') || 0)
      return json({ messages: ids.slice(start, start + 500).map(id => ({ id })), ...(start + 500 < ids.length && { nextPageToken: String(start + 500) }) })
    }
    if (path === '/labels') {
      if (init.method === 'GET') return json({labels:[...f.markers[owner].values()]})
      assert.equal(init.method, 'POST')
      const label = JSON.parse(init.body)
      assert.equal(label.messageListVisibility, 'hide'); assert.equal(label.labelListVisibility, 'labelHide')
      const saved = {name:label.name, id:`Label_recovery${++f.labelWrites}`, type:'user'}
      f.markers[owner].set(saved.id,saved); return json(saved)
    }
    if (path.startsWith('/labels/')) {
      assert.equal(init.method, 'GET')
      const stored = f.markers[owner].get(decodeURIComponent(path.slice('/labels/'.length)))
      return stored ? json(stored) : json({},404)
    }
    if (path === '/messages/batchModify') {
      assert.equal(init.method, 'POST')
      const data = JSON.parse(init.body)
      assert.ok(data.ids.length > 0 && data.ids.length <= 1000)
      assert.equal(new Set(data.ids).size, data.ids.length)
      const isUndo = !data.addLabelIds.includes('TRASH')
      const marker = [...data.addLabelIds, ...data.removeLabelIds].find(l => l.startsWith('Label_recovery'))
      assert.ok(marker)
      f.batches.push({ owner, isUndo, ...data })
      function apply(ids = data.ids) {
        for (const id of ids) {
          const item = messages.get(id)
          assert.ok(item, 'writes must not target a disappeared message')
          if (isUndo) assert.ok(item.labels.has(marker) && item.labels.has('TRASH'), 'only undo our own committed move')
          else assert.ok(!['TRASH', 'STARRED', 'IMPORTANT', 'DRAFT', 'SENT'].some(label => item.labels.has(label)), 'protected mail was targeted')
          for (const label of data.addLabelIds) item.labels.add(label)
          for (const label of data.removeLabelIds) item.labels.delete(label)
          item.version++
        }
      }
      if (f.hook) { const res = f.hook({ data, isUndo, apply }); if (res) return res }
      apply(); return new Response(null, { status: 204 })
    }
    assert.match(path, /^\/messages\/m\d+$/); assert.equal(init.method, 'GET')
    const fmt = url.searchParams.get('format'), fields = url.searchParams.get('fields')
    assert.ok(['minimal', 'metadata'].includes(fmt)); assert.doesNotMatch(fields, /snippet|body|parts|raw|data|attachment/i)
    const headers = url.searchParams.getAll('metadataHeaders')
    assert.ok(headers.every(h => h === 'From' || h === 'Subject'))
    if (fmt === 'metadata') assert.ok(headers.includes('From'))
    else assert.equal(headers.length, 0)
    const item = messages.get(path.split('/').pop())
    if (!item) return json({}, 404)
    return json({ id: item.id, historyId: String(item.version), labelIds: [...item.labels],
      ...(fmt === 'metadata' && { payload: { headers: headers.map(name => ({ name, value: name === 'From' ? item.from : item.subject })) } }) })
  }
  const app = reload(configured)
  return Object.assign(f, { app, google })
}

function nativeFixture(t) {
  const device = { platform: 'android', available: true, registrations: 0, calls: 0 }
  t.mock.method(Capacitor, 'getPlatform', () => device.platform)
  t.mock.method(Capacitor, 'isNativePlatform', () => device.platform !== 'web')
  t.mock.method(Capacitor, 'isPluginAvailable', name => { assert.equal(name, 'GmailConsent'); return device.available })
  t.mock.method(core, 'registerPlugin', (...args) => {
    assert.deepEqual(args, ['GmailConsent']); device.registrations++
    return { async authorize(...options) { assert.deepEqual(options, []); device.calls++; return device.grant() } }
  })
  const f = fixture(0, { ...CLIENTS })
  device.grant = () => ({ accessToken: `fixture:mail:${f.owner}`, scopes: ['openid', EMAIL, MAIL] })
  return Object.assign(f, { device })
}

test('mail: local-only builds ignore old IDs, tokens and settings; no Google call or cached promise', async () => {
  const f = fixture(0, false)
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = 'old-fallback-must-not-enable-signin'
  process.env.GOOGLE_CLIENT_ID = 'old-server-value'
  localStorage.setItem('amar-zone-gdrive-token', JSON.stringify({ accessToken: 'old-combined-grant', expiresAt: Date.now() + 600000 }))
  localStorage.setItem('amar-zone-gdrive-backup-file-id', 'old-account-file')
  const app = reload(false)
  assert.equal(app.gdriveAuth.isConfigured(), false); assert.equal(app.gdriveAuth.isConnected(), false)
  assert.equal(localStorage.getItem('amar-zone-gdrive-token'), null); assert.equal(localStorage.getItem('amar-zone-gdrive-backup-file-id'), null)
  await assert.rejects(app.gdriveAuth.connect(), /not configured/)
  await assert.rejects(app.gdriveAuth.getValidToken(), /No current Drive session/)
  await assert.rejects(app.gmailAuth.connect(), /not configured/)
  assert.equal(f.requests, 0); assert.equal(f.grants.length, 0)
})

test('mail: iOS, old APKs and missing, invalid or wrong-project Android configurations cannot start consent', async t => {
  const f = nativeFixture(t), device = f.device
  for (const [platform, available, ids, reason] of [
    ['ios', true, CLIENTS, /unavailable in this native app/], ['android', false, CLIENTS, /does not include separate Gmail consent/],
    ...[{}, { web: CLIENTS.web }, { ...CLIENTS, android: 'not-a-client' },
      { ...CLIENTS, android: '999-fictionalandroid.apps.googleusercontent.com' }, { ...CLIENTS, android: CLIENTS.web }].map(ids => ['android', true, ids, /not configured/]),
  ]) {
    device.platform = platform; device.available = available
    const app = reload(ids)
    if (!available) assert.equal(app.gdriveAuth.isConfigured(), true, 'an old APK can still use Drive')
    assert.match(app.gmailUnavailable(), reason); await assert.rejects(app.gmailAuth.connect(), reason)
    assert.equal(app.gmailAuth.current(), null)
  }
  assert.equal(device.registrations, 0); assert.equal(device.calls, 0); assert.equal(f.requests, 0); assert.deepEqual(f.grants, [])
  device.platform = 'web'
  const web = reload({ web: CLIENTS.web })
  assert.equal(web.gmailUnavailable(), null); assert.equal((await web.gmailAuth.connect()).id, 'google-sub-a')
  assert.equal(f.grants[0].scope, `openid email ${MAIL}`); assert.equal(device.registrations, 0)
})

test('mail: Android-only configuration does not enable Drive; a rejected APK identity opens no Gmail session', async t => {
  const f = nativeFixture(t)
  const app = reload({ android: CLIENTS.android })
  assert.equal(app.gmailUnavailable(), null)
  assert.equal(app.gdriveAuth.isConfigured(), false)
  f.device.grant = () => { throw Object.assign(new Error('native detail'), { code: 'APK_REGISTRATION_MISMATCH' }) }
  await assert.rejects(app.gmailAuth.connect(), /registered SelfSync Android client, package and signing certificate/)
  assert.equal(f.requests, 0); assert.equal(app.gmailAuth.current(), null)
  f.device.grant = () => ({ accessToken: 'fixture:mail:a', scopes: ['openid', EMAIL, MAIL] })
  assert.equal((await app.gmailAuth.connect()).id, 'google-sub-a')
  assert.deepEqual(f.grants, [])
})

test('mail: Android consent is opt-in and independent of an already connected Drive account', async t => {
  const f = nativeFixture(t), { gmailAuth, gdriveAuth } = f.app, device = f.device
  device.platform = 'web'; await gdriveAuth.connect()
  device.platform = 'android'; f.owner = 'b'
  const before = f.requests
  assert.equal(f.app.gmailUnavailable(), null); assert.equal(gmailAuth.current(), null); assert.equal(device.registrations, 0); assert.equal(device.calls, 0)
  const account = await gmailAuth.connect()
  assert.equal(device.calls, 1); assert.equal(f.requests, before + 2); assert.equal(f.grants.length, 1)
  assert.deepEqual(account, { id: 'google-sub-b', email: 'b@example.test' }); assert.ok(Object.isFrozen(account))
  assert.equal(gmailAuth.credential(account), 'fixture:mail:b'); onlyRoster(account)
  const session = gmailAuth.snapshot(), lease = gmailAuth.signalFor(account), grant = device.grant
  device.grant = async () => { throw Object.assign(new Error('private bridge detail'), { code: 'CANCELLED' }) }
  await assert.rejects(gmailAuth.connect(), { message: 'Gmail sign-in was cancelled.' })
  assert.equal(gmailAuth.snapshot(), session); assert.equal(gmailAuth.credential(account), 'fixture:mail:b')
  device.grant = () => { throw Object.assign(new Error('private bridge detail'), { code: 'SCOPES_REJECTED' }) }
  await assert.rejects(gmailAuth.connect(), /only the required permissions/)
  assert.equal(await gdriveAuth.getValidToken(), 'fixture:drive:a'); assert.equal(f.requests, before + 2)
  assert.equal(gmailAuth.snapshot(), session); assert.equal(lease.aborted, false)
  assert.equal(f.grants.length, 1); assert.equal(device.registrations, 1); onlyRoster(account)
  device.grant = grant; f.owner = 'a'
  await assert.rejects(gmailAuth.connect(account), /does not match/); assert.equal(gmailAuth.snapshot(), session)
  const other = await gmailAuth.connect(), calls = device.calls
  assert.equal(lease.aborted, true); assert.equal(gmailAuth.switchAccount(account.id), true); assert.equal(device.calls, calls)
  assert.equal(gmailAuth.credential(account), 'fixture:mail:b'); assert.equal(await gdriveAuth.getValidToken(), 'fixture:drive:a'); onlyRoster(account, other)
})

test('mail: Android rejects malformed grants, missing identity scopes and unexpected permissions before sending a bearer', async t => {
  const f = nativeFixture(t), { gmailAuth } = f.app, valid = f.device.grant()
  for (const grant of [null, {}, { ...valid, accessToken: '' }, { ...valid, accessToken: 'bad\r\nheader' },
    ...[null, `openid email ${MAIL}`, ['openid', 'email'], ['openid', MAIL], ['email', MAIL],
      [...valid.scopes, 'profile'], [...valid.scopes, DRIVE], ['openid', MAIL, 'https://mail.google.com/']].map(scopes => ({ ...valid, scopes }))]) {
    f.device.grant = () => grant
    await assert.rejects(gmailAuth.connect(), /only the required permissions/)
    assert.equal(gmailAuth.current(), null)
  }
  for (const expiresIn of [null, '90', 0, 30, NaN, Infinity, Number.MAX_VALUE]) {
    f.device.grant = () => ({ ...valid, expiresIn })
    await assert.rejects(gmailAuth.connect(), /expired or invalid/)
  }
  assert.equal(f.requests, 0); assert.deepEqual(f.grants, [])
  f.device.grant = () => ({ ...valid, scopes: ['openid', 'email', MAIL] })
  assert.equal((await gmailAuth.connect()).id, 'google-sub-a'); assert.equal(f.requests, 2)
  gmailAuth.disconnect(); assert.equal(gmailAuth.current(), null); assert.equal(gmailAuth.expiresAt(), 0)
})

test('mail: Android requires verified userinfo and a matching Gmail mailbox, including after a failed network or profile check', async t => {
  const f = nativeFixture(t), { gmailAuth } = f.app
  f.unverified = true
  await assert.rejects(gmailAuth.connect(), /verified account identity/); assert.equal(f.requests, 1)
  f.unverified = false
  for (const [profile, reason] of [[() => json({ emailAddress: 'b@example.test' }), /verify the selected Gmail mailbox/],
    [() => json({}, 401), /verify the selected Gmail mailbox/], [() => { throw new TypeError('Failed to fetch') }, /Failed to fetch/]]) {
    f.profile = profile
    await assert.rejects(gmailAuth.connect(), reason); assert.equal(gmailAuth.current(), null); assert.equal(gmailAuth.expiresAt(), 0)
  }
  f.profile = email => json({ emailAddress: email.toUpperCase() })
  assert.equal((await gmailAuth.connect()).email, 'a@example.test'); assert.equal(f.requests, 9)
  assert.deepEqual(f.grants, []); onlyRoster(gmailAuth.current())
})

test('mail: disconnect and a superseding connect ignore late native consent and mailbox replies', async t => {
  const f = nativeFixture(t), { gmailAuth } = f.app, valid = f.device.grant
  for (const phase of ['consent', 'profile']) {
    let release, enter
    const entered = new Promise(resolve => { enter = resolve })
    const hold = () => new Promise(resolve => { release = resolve; enter() })
    f.owner = 'a'
    if (phase === 'consent') f.device.grant = hold; else f.profile = hold
    const old = gmailAuth.connect(); await entered
    if (phase === 'consent') gmailAuth.disconnect()
    f.device.grant = valid; f.profile = null; f.owner = 'b'
    const fresh = gmailAuth.connect()
    await assert.rejects(old, /cancelled/)
    const current = await fresh, requests = f.requests
    release(phase === 'consent' ? { ...valid(), accessToken: 'fixture:mail:a' } : json({ emailAddress: 'a@example.test' }))
    await new Promise(setImmediate)
    assert.equal(gmailAuth.current(), current); assert.equal(current.email, 'b@example.test'); assert.equal(f.requests, requests)
  }
  assert.equal(f.requests, 6); assert.deepEqual(f.grants, [])
})

test('mail: no SDK expiry uses only a local five-minute limit; an earlier Gmail 401 ends it without silent reauthorization', async t => {
  const f = nativeFixture(t), { gmailAuth, previewGmail } = f.app, valid = f.device.grant
  let now = 1_000_000
  t.mock.method(Date, 'now', () => now)
  const account = await gmailAuth.connect()
  assert.equal(gmailAuth.expiresAt(), now + 5 * 60_000)
  now = gmailAuth.expiresAt(); assert.equal(gmailAuth.current(), null); assert.throws(() => gmailAuth.credential(account), /local session ended/)
  f.device.grant = () => ({ ...valid(), expiresIn: 90 })
  await gmailAuth.connect(); assert.equal(gmailAuth.expiresAt(), now + 60_000)
  f.profile = email => { now += 90_000; return json({ emailAddress: email }) }
  await assert.rejects(gmailAuth.connect(), /ended before verification/); assert.equal(gmailAuth.current(), null)
  f.profile = null; f.device.grant = valid
  const fresh = await gmailAuth.connect(), calls = f.device.calls
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    assert.ok(String(input).startsWith(`${f.app.GMAIL_BASE}/messages?`)); assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer fixture:mail:a')
    return json({}, 401)
  })
  await assert.rejects(previewGmail(fresh, 'large-10m'), /Gmail permission expired/)
  assert.equal(gmailAuth.current(), null); assert.equal(gmailAuth.expiresAt(), 0); assert.equal(f.device.calls, calls); assert.deepEqual(f.grants, [])
})

test('drive: encrypted backup uploads use multipart/related in appDataFolder', async () => {
  const { app } = fixture()
  await app.gdriveAuth.connect()
  assert.equal((await app.gdriveAuth.uploadToAppDataFolder('selfsync-backup-fixture.json', '{"data":"fixture"}')).id, 'fixture-drive-file')
})

test('mail: denying a separate Gmail grant does not disconnect Drive or confer mail access', async () => {
  const f = fixture(), { gdriveAuth, gmailAuth } = f.app
  assert.equal((await gdriveAuth.connect()).email, 'a@example.test')
  assert.ok(f.grants[0].scope.includes(DRIVE)); assert.ok(!f.grants[0].scope.includes(MAIL))
  const before = f.requests
  f.deny = true
  await assert.rejects(gmailAuth.connect(), /permission was not granted/)
  assert.equal(f.requests, before); assert.equal(gmailAuth.current(), null); assert.ok(gdriveAuth.isConnected())
  assert.equal(await gdriveAuth.getValidToken(), 'fixture:drive:a')
  f.deny = false; f.owner = 'b'
  assert.equal((await gmailAuth.connect()).email, 'b@example.test')
  assert.ok(f.grants.slice(1).every(c => c.scope === `openid email ${MAIL}` && c.prompt === 'consent select_account'))
  assert.ok(f.grants.every(c => c.include_granted_scopes === false)); onlyRoster(gmailAuth.current())
  await gdriveAuth.disconnect(); assert.equal(gmailAuth.current().email, 'b@example.test')
  gmailAuth.disconnect(); assert.equal(gmailAuth.current(), null)
})

test('mail: a failed GIS load can be retried without a stale script or rejected singleton', async () => {
  const f = fixture(), { gmailAuth } = f.app
  delete window.google
  let scripts = 0, attached = null
  globalThis.document = { querySelector: () => attached, createElement() {
    const script = new EventTarget(); script.remove = () => { attached = null }; return script
  }, head: { appendChild(script) {
    attached = script; scripts++
    queueMicrotask(() => { if (scripts === 2) window.google = f.google; script.dispatchEvent(new Event(scripts === 2 ? 'load' : 'error')) })
  } } }
  try {
    await assert.rejects(gmailAuth.connect(), /could not load/)
    assert.equal(attached, null)
    assert.equal((await gmailAuth.connect()).id, 'google-sub-a'); assert.equal(scripts, 2)
  } finally { delete globalThis.document }
})

test('mail: a late consent callback after cancel cannot open an account or fetch metadata', async () => {
  const f = fixture(), { gmailAuth } = f.app
  let waiting
  window.google.accounts.oauth2.initTokenClient = config => { waiting = config; return { requestAccessToken() {} } }
  const signIn = gmailAuth.connect()
  gmailAuth.disconnect(); waiting.callback({ access_token: 'obsolete', expires_in: 3600, scope: waiting.scope })
  await assert.rejects(signIn, /cancelled/); assert.equal(gmailAuth.current(), null); assert.equal(f.requests, 0)
})

test('mail: freezes eligible IDs, mailbox and samples; skips protected or changed mail and never re-lists on confirmation', async () => {
  const f = fixture(12), app = f.app, account = await app.gmailAuth.connect(), box = f.boxes.a
  box.get('m1').labels.add('STARRED'); box.get('m2').labels.add('IMPORTANT'); box.get('m3').labels.add('TRASH')
  box.get('m4').labels.add('SENT'); box.get('m5').labels.add('DRAFT'); box.get('m6').from = 'not one mailbox'
  localStorage.setItem('selfsync-gmail-protected-senders', '["sender7@example.test"]')
  f.rateLimit = true
  const updates = [], preview = await app.previewGmail(account, 'large-10m', { onProgress: p => updates.push(p) })
  assert.ok(updates.some(p => p.phase.includes('retry'))); assert.equal(preview.scanned, 12)
  assert.deepEqual(preview.entries.map(e => e.id), ['m8', 'm9', 'm10', 'm11', 'm12'])
  assert.deepEqual(preview.samples.map(s => s.id), preview.entries.map(e => e.id)); assert.equal(preview.samples[0].subject, 'Synthetic subject 8')
  for (const obj of [preview, preview.entries, preview.entries[0], preview.samples, preview.samples[0], preview.account]) assert.ok(Object.isFrozen(obj))
  const pages = f.lists
  await assert.rejects(app.trashGmailMatches({ ...preview, entries: [...preview.entries, { id: 'm1' }] }), /frozen preview/)
  assert.equal(f.labelWrites, 0)
  await app.setProtectedSender(account, ' Sender8@example.test ', true)
  box.get('m9').labels.add('IMPORTANT'); box.get('m10').version++; box.delete('m11'); box.set('m13', row(13))
  f.owner = 'b'; await app.gmailAuth.connect()
  await assert.rejects(app.trashGmailMatches(preview), /account changed/); assert.equal(f.batches.length, 0)
  f.owner = 'a'; await app.gmailAuth.connect()
  const result = await app.trashGmailMatches(preview)
  assert.equal(result.moved, 1); assert.deepEqual(f.batches.flatMap(b => b.ids), ['m12']); assert.equal(f.lists, pages)
  assert.ok(!box.get('m13').labels.has('TRASH'))
  await assert.rejects(app.trashGmailMatches(preview), /already confirmed/)
  assert.equal(app.getGmailHistory(account).length, 1)
})

test('mail: 1,001 mixed inbox/archive messages, partial move and Undo, lost acknowledgement and restart; restore only our changes', async () => {
  const f = fixture(1001), box = f.boxes.a
  let app = f.app, account = await app.gmailAuth.connect()
  const original = new Map([...box].map(([id, m]) => [id, sorted(m.labels)]))
  const preview = await app.previewGmail(account, 'large-10m')
  assert.equal(preview.entries.length, 1001); assert.equal(f.lists, 3)
  f.hook = ({ data, apply }) => {
    if (data.ids[0] === 'm901') { apply(data.ids.slice(0, 37)); return json({}, 503) }
  }
  await assert.rejects(app.trashGmailMatches(preview), /busy \(503\)/)
  let [item] = app.getGmailHistory(account)
  assert.deepEqual([item.moved, item.uncertain, item.ready], [900, 100, 1])
  assert.equal([...box.values()].filter(m => m.labels.has('TRASH')).length, 937)
  for (let i = 0; i < localStorage.length; i++) assert.doesNotMatch(localStorage.getItem(localStorage.key(i)), /fixture:|Synthetic subject|sender1@example/)
  box.get('m4').labels.add('Label_addedLater')
  box.get('m938').labels.add('TRASH'); box.get('m938').version++ // Trashed independently, with no operation label.
  app = reload(); assert.equal(app.gmailAuth.current(), null)
  f.owner = 'b'; const other = await app.gmailAuth.connect()
  assert.deepEqual(app.getGmailHistory(other), []); await assert.rejects(app.continueGmailOperation(other, item.id, 'undo'), /No cleanup history/)
  f.owner = 'a'; account = await app.gmailAuth.connect()
  let lost = true
  f.hook = ({ data, isUndo, apply }) => {
    if (lost && isUndo) { lost = false; apply(data.ids); throw new TypeError('Synthetic lost response') }
  }
  await assert.rejects(app.continueGmailOperation(account, item.id, 'undo'), /Synthetic lost response/)
  app = reload(); account = await app.gmailAuth.connect(); f.hook = null
  item = await app.continueGmailOperation(account, item.id, 'undo')
  assert.equal(item.restored, 937); assert.equal(item.moved, 0); assert.equal(item.ready, 0); assert.equal(item.canRetry, false)
  assert.equal(item.uncertain, 62, 'no acknowledgement/marker: report uncertainty, not a fabricated successful move or Undo')
  for (const [id, m] of box) {
    const expected = [...original.get(id)]
    if (id === 'm4') expected.push('Label_addedLater')
    if (id === 'm938') expected.push('TRASH')
    assert.deepEqual(sorted(m.labels), sorted(expected), id)
  }
  const undone = f.batches.filter(b => b.isUndo).flatMap(b => b.ids)
  assert.equal(undone.length, 937); assert.equal(new Set(undone).size, 937); assert.equal(f.lists, 3)
  assert.ok(f.batches.every(b => b.owner === 'a'))
})

test('mail: cancellation checkpoints an already dispatched batch; retry rechecks only the remaining frozen IDs', async () => {
  const f = fixture(201), app = f.app, account = await app.gmailAuth.connect()
  const stopped = new AbortController(); stopped.abort()
  await assert.rejects(app.previewGmail(account, 'large-10m', { signal: stopped.signal }), { name: 'AbortError' })
  const preview = await app.previewGmail(account, 'large-10m')
  await assert.rejects(app.trashGmailMatches(preview, { signal: stopped.signal }), { name: 'AbortError' })
  assert.equal(f.labelWrites, 0); assert.deepEqual(app.getGmailHistory(account), [])
  const controller = new AbortController()
  f.hook = () => { controller.abort(); f.hook = null }
  await assert.rejects(app.trashGmailMatches(preview, { signal: controller.signal }), { name: 'AbortError' })
  const [item] = app.getGmailHistory(account)
  assert.deepEqual([item.moved, item.ready, item.uncertain], [0, 101, 100]); assert.equal(f.batches.length, 1)
  f.boxes.a.get('m101').labels.add('STARRED'); f.boxes.a.set('m202', row(202))
  const finished = await app.continueGmailOperation(account, item.id, 'retry')
  assert.equal(finished.moved, 200); assert.equal(finished.skipped, 1); assert.equal(finished.ready, 0); assert.equal(f.lists, 1)
  assert.ok(!f.boxes.a.get('m202').labels.has('TRASH'))
})

test('mail: an empty successful response is not reported as a completed batch without matching labels', async () => {
  const f = fixture(3), app = f.app, account = await app.gmailAuth.connect()
  const preview = await app.previewGmail(account, 'large-10m')
  f.hook = ({ data, apply }) => { apply(data.ids.slice(0, 1)); return new Response(null, { status: 204 }) }
  await assert.rejects(app.trashGmailMatches(preview), /not every label change could be verified/)
  const [partial] = app.getGmailHistory(account)
  assert.equal(partial.moved, 1); assert.equal(partial.uncertain, 2)
  f.hook = null
  const result = await app.continueGmailOperation(account, partial.id, 'retry')
  assert.equal(result.moved, 3); assert.deepEqual(f.batches[1].ids, ['m2', 'm3'])
})

test('mail: Undo restores Spam, preserves unrelated labels and leaves independently untrashed messages alone', async () => {
  const f = fixture(3), app = f.app, account = await app.gmailAuth.connect()
  f.boxes.a.get('m1').labels = new Set(['SPAM', 'Label_Keep']); f.boxes.a.get('m2').labels = new Set(['SPAM'])
  const preview = await app.previewGmail(account, 'spam'); assert.equal(preview.entries.length, 2)
  const op = await app.trashGmailMatches(preview)
  f.boxes.a.get('m2').labels.delete('TRASH'); f.boxes.a.get('m2').labels.add('INBOX')
  const result = await app.continueGmailOperation(account, op.id, 'undo')
  assert.equal(result.changed, 1); assert.equal(result.restored, 1)
  assert.deepEqual(sorted(f.boxes.a.get('m1').labels), ['Label_Keep', 'SPAM'])
  assert.ok(f.boxes.a.get('m2').labels.has('INBOX')); assert.ok(!f.boxes.a.get('m2').labels.has('SPAM'))
})

test('mail: unavailable journal/lock/protection rules fail closed; preview never writes Gmail', async t => {
  const f = fixture(1), app = f.app, account = await app.gmailAuth.connect()
  const snapshot = await app.previewGmail(account, 'large-10m')
  const requests = f.requests
  const storageFailure = t.mock.method(localStorage, 'setItem', () => { throw new Error('QuotaExceededError') })
  await assert.rejects(app.trashGmailMatches(snapshot), /Cannot save Undo history/)
  assert.equal(f.requests, requests); assert.equal(f.labelWrites, 0); storageFailure.mock.restore()
  localStorage.setItem('selfsync-gmail-protected-senders', 'not JSON')
  await assert.rejects(app.previewGmail(account, 'large-10m')); assert.equal(f.requests, requests)
  await assert.rejects(app.trashGmailMatches(snapshot)); assert.equal(f.requests, requests)
  localStorage.clear(); navigator.locks = undefined
  assert.match(app.mailWriteDisabled(), /Preview only/)
  await assert.rejects(app.trashGmailMatches(snapshot), /Preview only/); assert.equal(f.requests, requests)
  assert.equal((await app.previewGmail(account, 'large-10m')).entries.length, 1); assert.equal(f.labelWrites, 0)
})

test('mail: a storage failure after Gmail commits leaves a recoverable pre-write journal', async t => {
  const f = fixture(3), app = f.app, account = await app.gmailAuth.connect(), save = localStorage.setItem.bind(localStorage)
  const snapshot = await app.previewGmail(account, 'large-10m')
  const failure = t.mock.method(localStorage, 'setItem', (key, raw) => {
    if (key.startsWith('selfsync-gmail-op-') && JSON.parse(raw).entries.some(e => e.state === 'moved')) throw new Error('synthetic storage failure')
    save(key, raw)
  })
  await assert.rejects(app.trashGmailMatches(snapshot), /Cannot save Undo history/)
  const [op] = app.getGmailHistory(account); assert.equal(op.uncertain, 3); assert.equal(op.moved, 0)
  failure.mock.restore()
  const fresh = reload(), restored = await fresh.continueGmailOperation(await fresh.gmailAuth.connect(), op.id, 'undo')
  assert.equal(restored.restored, 3); assert.equal(restored.uncertain, 0)
  assert.deepEqual(sorted(f.boxes.a.get('m2').labels), sorted(row(2).labels))
})
