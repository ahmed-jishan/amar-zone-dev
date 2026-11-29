const { test } = require('node:test')
const assert = require('node:assert/strict')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const vm = require('node:vm')
const { storageRepairScript } = require('@/lib/startup/storageRepairScript')

test('offline-only configuration is valid; partial or placeholder credentials are not', () => {
  const script = path.resolve(__dirname, '../scripts/validate-google-auth-env.cjs')
  function check(web, android) {
    return spawnSync(process.execPath, [script], { cwd: os.tmpdir(), encoding: 'utf8', env: { ...process.env, NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID: web, NEXT_PUBLIC_GOOGLE_ANDROID_CLIENT_ID: android } })
  }
  assert.match(check('', '').stdout, /Local-only/)
  const id = '1000000000-configurationfixture.apps.googleusercontent.com'
  assert.equal(check(id, '').status, 1)
  assert.equal(check(id, '0000-placeholder.apps.googleusercontent.com').status, 1)
  assert.equal(check(id, id).status, 0)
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
