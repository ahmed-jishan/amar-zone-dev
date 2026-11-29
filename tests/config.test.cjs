const { test } = require('node:test')
const assert = require('node:assert/strict')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const vm = require('node:vm')
const { storageRepairScript } = require('@/lib/startup/storageRepairScript')
const { clientId, registration } = require('@/lib/sync/googleProject.cjs')
const { configErrors } = require('../scripts/validate-google-auth-env.cjs')

test('default build stays offline without credentials; asking for connected Android never silently succeeds', () => {
  const script = path.resolve(__dirname, '../scripts/validate-google-auth-env.cjs')
  function check(web, android, ...args) {
    return spawnSync(process.execPath, [script, ...args], { cwd: os.tmpdir(), encoding: 'utf8', env: { ...process.env, NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID: web, NEXT_PUBLIC_GOOGLE_ANDROID_CLIENT_ID: android } })
  }
  const offline = check('', '')
  assert.equal(offline.status, 0); assert.match(offline.stdout, /Local-only/)
  assert.equal(check('', '', '--require-android').status, 1)
  assert.equal(check(registration.web.clientId, '').status, 0)
  assert.equal(check(registration.web.clientId, registration.android.clientId, '--require-android').status, 0)
})

test('matching official Android registration works without Web; client types and Cloud projects cannot be mixed', () => {
  const web = '100000000001-webfixture.apps.googleusercontent.com', android = '100000000001-androidfixture.apps.googleusercontent.com'
  const record = { targetProject: {id: 'fixture-project', number: '100000000001'}, web: {clientId: web}, android: {packageName: 'com.selfsync.fixture', clientId: android} }
  assert.deepEqual(configErrors('', android, true, record), [])
  assert.deepEqual(configErrors(web, android, true, record), [])
  assert.deepEqual(configErrors(web, '', false, record), [])
  assert.equal(clientId(android, 'web', record), '')
  assert.equal(clientId(web, 'android', record), '')
  assert.equal(clientId(android, 'android', record), android)
  assert.ok(configErrors('100000000001-other.apps.googleusercontent.com', android, true, record).length)
  for (const wrong of ['fixture-project', '100000000001', '999-other.apps.googleusercontent.com', '100000000001-placeholder.apps.googleusercontent.com']) {
    assert.ok(configErrors('', wrong, true, record).length)
  }
  assert.ok(configErrors(android, android, true, record).length)
  const conflicting = { ...record, targetProject: { id: 'another-project', number: '999' } }
  assert.match(configErrors('', android, true, conflicting).join(' '), /prefix 100000000001.*another-project \(999\)/)
  assert.equal(clientId(android, 'android', conflicting), '')
  assert.deepEqual(configErrors('', '', false, conflicting), [])
})

test('first paint reads only appearance, never rewrites or erases unreadable records', () => {
  const reads = []
  let dark, raw = '{"state":{"theme":"light","language":"en"}}'
  const root = { classList: { toggle: (_, val) => { dark = val } } }
  const ctx = { document: { documentElement: root }, localStorage: { getItem: k => { reads.push(k); return raw } } }
  vm.runInNewContext(storageRepairScript, ctx)
  assert.equal(dark, false)
  assert.equal(root.lang, 'en')
  raw = 'invalid fixture'
  vm.runInNewContext(storageRepairScript, ctx)
  assert.deepEqual(reads, ['selfsync-settings', 'selfsync-settings'])
})
