'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
require('./register.cjs')

const KEY = 'selfsync-gmail-accounts-v1'
const WEB_ID = '100000000001-fixture.apps.googleusercontent.com'
const SCOPE = 'openid email https://www.googleapis.com/auth/gmail.modify'
const USERINFO = 'https://www.googleapis.com/oauth2/v3/userinfo'
const PROFILE = 'https://gmail.googleapis.com/gmail/v1/users/me/profile?fields=emailAddress'
process.env.NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID = WEB_ID
process.env.NEXT_PUBLIC_GOOGLE_ANDROID_CLIENT_ID = ''
const config = test.mock.method(require('@/lib/sync/googleProject.cjs'), 'clientId', (id, platform) => platform === 'web' && id === WEB_ID ? id : null)
test.after(() => config.mock.restore())
const authPath = require.resolve('@/lib/mail/gmailAuth')
const fresh = () => { delete require.cache[authPath]; return require(authPath).gmailAuth }
const pair = owner => ({ id: `fixture-sub-${owner}`, email: `${owner}@example.test` })
const connected = auth => auth.snapshot().accounts.map(({ account, connected }) => [account.id, connected])
const stored = () => JSON.parse(localStorage.getItem(KEY))
const flush = () => new Promise(setImmediate)
function deferred() {
  let resolve
  const promise = new Promise(r => { resolve = r })
  return { promise, resolve }
}

// Exercise the real web verification path without a real client, Google session, or network.
function fixture() {
  localStorage.clear()
  const f = { owner: 'a', seconds: 3600, consents: 0, requests: [], consent: null, reply: null }
  globalThis.window = new EventTarget()
  window.google = { accounts: { oauth2: { initTokenClient(cfg) {
    assert.equal(cfg.client_id, WEB_ID); assert.equal(cfg.scope, SCOPE)
    assert.equal(cfg.include_granted_scopes, false); assert.equal(cfg.prompt, 'consent select_account')
    return { requestAccessToken() {
      f.consents++
      const grant = { access_token: `synthetic:${f.owner}`, expires_in: f.seconds, scope: SCOPE }
      if (f.consent) f.consent(cfg, grant); else cfg.callback(grant)
    } }
  } } } }
  globalThis.fetch = async (url, init) => {
    assert.ok(url === USERINFO || url === PROFILE, 'Only identity and mailbox verification may reach fetch')
    assert.equal(init.cache, 'no-store')
    const match = /^Bearer synthetic:([abc])$/.exec(new Headers(init.headers).get('Authorization'))
    assert.ok(match, 'Unknown or wrong-purpose bearer')
    const { id, email } = pair(match[1]), phase = url === USERINFO ? 'identity' : 'profile'
    f.requests.push([phase, match[1]])
    const data = phase === 'identity' ? { sub: id, email: email.toUpperCase(), email_verified: true, name: 'Not for storage' } : { emailAddress: email }
    return f.reply?.(phase, data) ?? Response.json(data)
  }
  return Object.assign(f, { auth: fresh() })
}

test('auth: switch uses no consent, inactive grants are inaccessible, duplicate reauth rotates the lease', async () => {
  const f = fixture(), { auth } = f, { hydrate, snapshot, subscribe } = auth
  const updates = [], stop = subscribe(() => { updates.push(snapshot()); assert.equal(snapshot(), updates.at(-1)) })
  const initial = snapshot(); hydrate(); hydrate()
  assert.equal(snapshot(), initial); assert.deepEqual(updates, [])
  const a = await auth.connect(), tokenA = auth.credential(a), firstA = auth.signalFor(a)
  const oldView = snapshot()
  assert.equal(oldView.active, a); assert.equal(firstA, auth.signalFor({ ...a }))
  for (const node of [oldView, oldView.accounts, oldView.accounts[0], a]) assert.ok(Object.isFrozen(node))
  f.owner = 'b'; const b = await auth.connect(), tokenB = auth.credential(b), leaseB = auth.signalFor(b)
  assert.equal(firstA.aborted, true); assert.deepEqual(oldView.accounts, [{ account: a, connected: true, remembered: true }])
  assert.doesNotMatch(JSON.stringify(auth), /synthetic:|fixture-sub-/)
  assert.throws(() => auth.credential(a), /account changed/); assert.throws(() => auth.signalFor(a), /account changed/)
  assert.throws(() => auth.credential({ id: b.id, email: a.email }), /account changed/)
  assert.deepEqual(connected(auth), [[a.id, true], [b.id, true]])
  assert.equal(auth.switchAccount(a.id), true); assert.equal(leaseB.aborted, true)
  const back = snapshot(), secondA = auth.signalFor(a)
  auth.invalidate(tokenB); auth.invalidate(tokenB, leaseB); auth.invalidate(tokenA, firstA)
  assert.equal(auth.switchAccount(a.id), true); assert.equal(auth.switchAccount('missing'), false)
  assert.equal(snapshot(), back); assert.equal(back.epoch, oldView.epoch + 2); assert.equal(secondA.aborted, false)
  assert.equal(f.consents, 2); assert.equal(f.requests.length, 4)

  f.owner = 'a'; assert.equal(await auth.connect({ ...a }), a)
  const latest = snapshot(), thirdA = auth.signalFor(a)
  assert.equal(secondA.aborted, true); assert.equal(latest.epoch, back.epoch + 1)
  assert.equal(auth.credential(a), tokenA, 'Google may return an identical bearer')
  auth.invalidate(tokenA, secondA); assert.equal(snapshot(), latest)
  auth.invalidate(tokenA, thirdA); assert.equal(thirdA.aborted, true)
  assert.equal(auth.current(), null); assert.equal(auth.expiresAt(), 0)
  assert.deepEqual(connected(auth), [[a.id, false], [b.id, true]])
  assert.deepEqual(stored(), [a, b]); assert.equal(localStorage.length, 1)
  assert.equal(updates.length, 5); stop()
  assert.equal(auth.switchAccount(b.id), true); assert.equal(updates.length, 5)
})

test('auth: rejected consent, wrong expected pair, contradictory identities and failed verification preserve the active session', async t => {
  let now = 1_000_000
  t.mock.method(Date, 'now', () => now)
  const f = fixture(), { auth } = f, a = await auth.connect(), b = pair('b')
  const prior = auth.snapshot(), lease = auth.signalFor(a), raw = localStorage.getItem(KEY)
  let notices = 0
  auth.subscribe(() => { notices++ })
  f.owner = 'b'
  for (const fail of [
    { grant: { error: 'access_denied' }, reason: /permission was not granted/ },
    { grant: { scope: `${SCOPE} https://www.googleapis.com/auth/drive.appdata` }, reason: /permission was not granted/ },
    { grant: { expires_in: Number.MAX_VALUE }, reason: /expired or invalid/ },
    { expected: a, reason: /does not match/ }, { expected: { ...b, email: a.email }, reason: /does not match/ },
    { identity: { email_verified: false }, reason: /verified account identity/ },
    { profile: { emailAddress: a.email }, reason: /verify the selected Gmail mailbox/ },
    { status: 401, reason: /verify the selected Gmail mailbox/ },
    { identity: { sub: a.id }, reason: /does not match/ },
    { identity: { email: a.email }, profile: { emailAddress: a.email }, reason: /does not match/ },
    { grant: { access_token: 'synthetic:a' }, identity: { sub: b.id, email: b.email }, profile: { emailAddress: b.email }, reason: /does not match/ },
    { grant: { expires_in: 31 }, expireDuringProfile: true, reason: /ended before verification/ },
  ]) {
    f.consent = (cfg, grant) => cfg.callback({ ...grant, ...fail.grant })
    f.reply = (phase, data) => {
      if (phase === 'profile' && fail.expireDuringProfile) now += 1001
      return Response.json({ ...data, ...fail[phase] }, { status: phase === 'profile' && fail.status || 200 })
    }
    await assert.rejects(auth.connect(fail.expected), fail.reason)
    assert.equal(auth.snapshot(), prior); assert.equal(auth.signalFor(a), lease); assert.equal(lease.aborted, false)
    assert.equal(auth.credential(a), 'synthetic:a'); assert.equal(localStorage.getItem(KEY), raw)
  }
  assert.equal(notices, 0)
})

test('auth: cancel, reselecting A, or removing B prevents a late B consent, userinfo, or profile from taking over', async () => {
  const f = fixture(), { auth } = f, a = await auth.connect()
  f.owner = 'b'; const b = await auth.connect(); auth.switchAccount(a.id)
  const lease = auth.signalFor(a)
  for (const phase of ['consent', 'identity', 'profile']) {
    const entered = deferred(), release = deferred()
    f.consent = (cfg, grant) => {
      if (phase === 'consent') { entered.resolve(); void release.promise.then(() => cfg.callback(grant)) }
      else cfg.callback(grant)
    }
    f.reply = (step, data) => {
      if (phase === step) { entered.resolve(); return release.promise.then(() => Response.json(data)) }
    }
    const old = auth.connect(b), prior = auth.snapshot()
    await entered.promise
    assert.equal(auth.current(), a); assert.equal(auth.credential(a), 'synthetic:a')
    if (phase === 'consent') auth.cancelConnect()
    if (phase === 'identity') assert.equal(auth.switchAccount(a.id), true)
    if (phase === 'profile') auth.disconnect(b.id)
    await assert.rejects(old, /cancelled/)
    const before = f.requests.length
    release.resolve(); await flush()
    assert.equal(f.requests.length, before); assert.equal(auth.current(), a); assert.equal(auth.snapshot().epoch, prior.epoch)
    assert.equal(auth.signalFor(a), lease); assert.equal(lease.aborted, false)
    if (phase !== 'profile') assert.equal(auth.snapshot(), prior)
  }
  assert.deepEqual(stored(), [a]); assert.equal(auth.switchAccount(b.id), false)
})

test('auth: removing a target during an untargeted chooser cannot resurrect it or cancel an unrelated selection', async () => {
  const f = fixture(), { auth } = f, a = await auth.connect()
  f.owner = 'b'; const b = await auth.connect(); auth.switchAccount(a.id)
  let proceed
  f.consent = (cfg, grant) => { proceed = () => cfg.callback(grant) }
  const add = auth.connect(); auth.disconnect(b.id); proceed()
  await assert.rejects(add, /cancelled/); assert.equal(auth.current(), a); assert.deepEqual(stored(), [a])

  f.consent = null; await auth.connect(b); auth.switchAccount(a.id)
  f.owner = 'c'; f.consent = (cfg, grant) => { proceed = () => cfg.callback(grant) }
  const another = auth.connect(); auth.disconnect(b.id); proceed()
  assert.deepEqual(await another, pair('c')); assert.deepEqual(stored(), [a, pair('c')])
})

test('auth: expiry notifies without a read; switching to an expired mailbox leaves a healthy lease alone', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100_000 })
  const f = fixture(), { auth } = f
  f.seconds = 33; const a = await auth.connect()
  f.seconds = 31; f.owner = 'b'; const b = await auth.connect(); auth.switchAccount(a.id)
  const active = auth.snapshot(), lease = auth.signalFor(a), updates = []
  auth.subscribe(() => updates.push(auth.snapshot()))
  t.mock.timers.tick(1000)
  assert.equal(updates.length, 1); assert.equal(updates[0].active, a); assert.equal(updates[0].epoch, active.epoch)
  assert.deepEqual(connected(auth), [[a.id, true], [b.id, false]]); assert.equal(auth.switchAccount(b.id), false)
  assert.equal(lease.aborted, false); assert.equal(auth.credential(a), 'synthetic:a')
  t.mock.timers.tick(2000)
  assert.equal(lease.aborted, true); assert.equal(updates.length, 2); assert.equal(updates[1].active, null)
  assert.equal(updates[1].epoch, active.epoch + 1); assert.deepEqual(connected(auth), [[a.id, false], [b.id, false]])
  assert.equal(auth.switchAccount(a.id), false); assert.equal(auth.expiresAt(), 0); assert.equal(f.consents, 2)
  assert.deepEqual(stored(), [a, b]); assert.equal(f.requests.length, 4)
})

test('auth: SSR does not touch device data; client reload restores only disconnected identities and requires an explicit matching grant', async t => {
  const f = fixture(), a = await f.auth.connect()
  f.owner = 'b'; const b = await f.auth.connect(), browser = window
  delete globalThis.window
  const reads = t.mock.method(localStorage, 'getItem', () => { throw new Error('No storage during SSR') })
  const auth = fresh(), empty = auth.snapshot()
  auth.hydrate(); assert.equal(auth.snapshot(), empty); assert.equal(reads.mock.callCount(), 0)
  globalThis.window = browser; reads.mock.restore()
  const updates = []; auth.subscribe(() => updates.push(auth.snapshot()))
  auth.hydrate(); auth.hydrate(); assert.equal(updates.length, 1); assert.equal(updates[0].epoch, 0)
  for (const account of [a, b]) {
    assert.equal(auth.switchAccount(account.id), false); assert.throws(() => auth.credential(account), /session ended/)
    assert.throws(() => auth.signalFor(account), /session ended/)
  }
  assert.deepEqual(connected(auth), [[a.id, false], [b.id, false]]); assert.equal(auth.current(), null)
  assert.equal(f.consents, 2); assert.equal(f.requests.length, 4)
  await assert.rejects(auth.connect(a), /does not match/); assert.equal(auth.snapshot(), updates[0])
  await auth.connect(b); assert.equal(auth.credential(b), 'synthetic:b'); assert.deepEqual(connected(auth), [[a.id, false], [b.id, true]])
})

test('auth: forgetting never auto-selects another account or deletes its Undo journal; the roster is erase-only, not portable', async () => {
  const f = fixture(), { auth } = f, a = await auth.connect()
  const { getGmailHistory } = require('@/lib/mail/gmailCleaner')
  const { collectBackupPayload } = require('@/lib/backup/collector'), { getDeviceDataKeys } = require('@/lib/backup/device-data')
  const key = `selfsync-gmail-op-v1:${a.id}:fixture-op`, journal = JSON.stringify({ version: 1, id: 'fixture-op', account: a, presetId: 'spam',
    created: 1, marker: 'Label_recovery', undo: false, entries: [{ id: 'm1', historyId: '1', inbox: false, spam: true, state: 'moved' }] })
  localStorage.setItem(key, journal); localStorage.setItem('selfsync-gmail-unrelated', 'foreign')
  f.owner = 'b'; const b = await auth.connect(), lease = auth.signalFor(b)
  auth.disconnect(); assert.equal(lease.aborted, true); assert.equal(auth.current(), null); assert.deepEqual(stored(), [a])
  auth.disconnect(a.id); assert.equal(localStorage.getItem(KEY), null); assert.equal(localStorage.getItem(key), journal)
  assert.throws(() => getGmailHistory(a), /session ended/)
  await auth.connect(b); assert.deepEqual(getGmailHistory(b), []); assert.throws(() => getGmailHistory(a), /account changed/)
  f.owner = 'a'; await auth.connect(a); assert.equal(getGmailHistory(a)[0].canUndo, true)
  assert.deepEqual(collectBackupPayload(), {}); assert.deepEqual(new Set(getDeviceDataKeys(localStorage)), new Set([KEY, key]))
})

test('auth: invalid, future, duplicate or token-bearing storage is never trusted, repaired, or overwritten', async t => {
  const f = fixture(), a = pair('a'), b = pair('b')
  for (const raw of ['{bad', 'null', '{"version":2}', JSON.stringify([a, { ...b, accessToken: 'do-not-use' }]),
    JSON.stringify([a, a]), JSON.stringify([a, { ...b, email: a.email }]), JSON.stringify([a, { ...b, id: '' }])]) {
    localStorage.setItem(KEY, raw)
    const writes = t.mock.method(localStorage, 'setItem'), removes = t.mock.method(localStorage, 'removeItem')
    const auth = fresh(); auth.hydrate(); assert.deepEqual(auth.snapshot().accounts, [])
    assert.equal(auth.switchAccount(a.id), false); assert.throws(() => auth.credential(a), /session ended/)
    assert.deepEqual(await auth.connect(), a); auth.disconnect(); assert.equal(localStorage.getItem(KEY), raw)
    assert.equal(writes.mock.callCount(), 0); assert.equal(removes.mock.callCount(), 0)
    writes.mock.restore(); removes.mock.restore()
  }

  localStorage.removeItem(KEY); await f.auth.connect()
  localStorage.setItem(KEY, 'later corruption'); f.owner = 'b'; await f.auth.connect()
  f.auth.disconnect(b.id); assert.equal(localStorage.getItem(KEY), 'later corruption')
  assert.equal(f.auth.switchAccount(a.id), true); assert.equal(f.auth.credential(a), 'synthetic:a')
})

test('auth: denied storage permits verified RAM access; valid cross-tab roster changes neither import grants nor overwrite other identities', async t => {
  const f = fixture(), { auth } = f, a = pair('a'), b = pair('b'), c = pair('c')
  localStorage.setItem(KEY, JSON.stringify([c]))
  const blocked = t.mock.method(localStorage, 'getItem', () => { throw new Error('SecurityError') })
  auth.hydrate(); await auth.connect(); assert.equal(auth.credential(a), 'synthetic:a'); blocked.mock.restore()
  assert.deepEqual(stored(), [c]); assert.equal(auth.snapshot().accounts[0].remembered, false)
  const full = t.mock.method(localStorage, 'setItem', () => { throw new Error('QuotaExceededError') })
  f.owner = 'b'; await auth.connect(); assert.deepEqual(stored(), [c]); full.mock.restore()
  assert.deepEqual(auth.snapshot().accounts.map(row => row.remembered), [false, false])
  await auth.connect(b); assert.deepEqual(stored(), [c, b]); assert.equal(auth.snapshot().accounts[1].remembered, true)
  const lease = auth.signalFor(b), epoch = auth.snapshot().epoch
  const storageEvent = () => window.dispatchEvent(Object.assign(new Event('storage'), { key: KEY, storageArea: localStorage }))
  storageEvent(); assert.equal(auth.switchAccount(c.id), false); assert.equal(auth.snapshot().epoch, epoch); assert.equal(lease.aborted, false)
  localStorage.setItem(KEY, JSON.stringify([c])); storageEvent()
  assert.equal(lease.aborted, true); assert.equal(auth.current(), null); assert.equal(auth.switchAccount(b.id), false)
  assert.equal(auth.switchAccount(a.id), true, 'an unrelated RAM-only verified grant survives a roster edit')
  assert.equal(auth.credential(a), 'synthetic:a'); assert.deepEqual(stored(), [c]); assert.equal(f.consents, 3)
})

test('auth: a failed device forget ends access, reports the failure, and leaves only that row pending a removal retry', async t => {
  const f = fixture(), { auth } = f, a = await auth.connect()
  f.owner = 'b'; const b = await auth.connect(), lease = auth.signalFor(b)
  for (const [method, effect] of [['getItem', () => { throw new Error('denied') }], ['setItem', () => { throw new Error('full') }], ['setItem', () => {}]]) {
    const denied = t.mock.method(localStorage, method, effect)
    assert.throws(() => auth.disconnect(b.id), /saved account could not be removed/)
    denied.mock.restore()
    assert.equal(lease.aborted, true); assert.equal(auth.current(), null); assert.equal(auth.switchAccount(b.id), false)
    assert.throws(() => auth.credential(b), /session ended/); assert.deepEqual(stored(), [a, b])
    assert.deepEqual(auth.snapshot().accounts, [{ account: a, connected: true, remembered: true }, { account: b, connected: false, remembered: true }])
  }
  assert.equal(auth.switchAccount(a.id), true)
  const before = auth.snapshot(), other = auth.signalFor(a)
  auth.disconnect(b.id)
  assert.deepEqual(stored(), [a]); assert.equal(auth.snapshot().epoch, before.epoch); assert.equal(other.aborted, false)
  const refused = t.mock.method(localStorage, 'removeItem', () => {})
  assert.throws(() => auth.disconnect(), /saved account could not be removed/); assert.equal(other.aborted, true)
  refused.mock.restore(); auth.disconnect(a.id); assert.equal(localStorage.getItem(KEY), null); assert.deepEqual(auth.snapshot().accounts, [])
})
