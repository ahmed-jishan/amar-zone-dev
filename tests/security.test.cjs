const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { hashPin, validPin, verifyPin, checkPinAttempt, resetPinRetries, pinRetryUntil } = require('@/features/settings/utils/security')

function freshSettings() {
  const file = require.resolve('@/features/settings/store/settingsStore')
  delete require.cache[file]
  return require(file)
}

beforeEach(() => { localStorage.clear(); resetPinRetries() })

test('PIN enrollment normalizes Bengali digits, uses independent salts and rejects invalid input', async () => {
  assert.equal(validPin('a123'), false)
  assert.equal(validPin('1234567'), false)
  await assert.rejects(hashPin('123'))
  const a = await hashPin('১২৩৪'), b = await hashPin('1234')
  assert.notEqual(a, b)
  assert.ok(await verifyPin('1234', a))
  assert.ok(await verifyPin('১২৩৪', b))
  assert.equal(await verifyPin('9234', a), false)
  assert.equal(await verifyPin('1234', 'damaged'), false)
})

test('shipped PINs stay usable; repeated wrong attempts survive reload until cooldown expires', async () => {
  const original = '1509442' // Stored by 1.0 for the synthetic PIN 1234.
  const now = 1_000_000
  assert.ok(await verifyPin('1234', original))
  for (let i = 0; i < 4; i++) assert.equal(await checkPinAttempt('4321', original, now), 'wrong')
  assert.equal(await checkPinAttempt('4321', original, now), 'wait')
  assert.equal(pinRetryUntil(), now + 30000)
  const file = require.resolve('@/features/settings/utils/security'); delete require.cache[file]
  const afterRestart = require(file)
  assert.equal(await afterRestart.checkPinAttempt('1234', original, now + 100), 'wait')
  assert.equal(await afterRestart.checkPinAttempt('1234', original, now + 30000), 'ok')
  assert.equal(localStorage.getItem('selfsync-pin-retry-v1'), null)
})

test('settings upgrade retains lock but removes a legacy cloud password and unverified sync claim on disk', () => {
  localStorage.setItem('selfsync-settings', JSON.stringify({ version: 0, state: { pinEnabled: true, pinHash: '1509442', language: 'en', notificationCategories: { namaz: false }, syncPassword: 'fixture', gdriveConnected: true, lastSyncAt: '2024-01-01' } }))
  const { useSettingsStore } = freshSettings()
  assert.equal(useSettingsStore.getState()._hydrated, true)
  const saved = JSON.parse(localStorage.getItem('selfsync-settings'))
  assert.equal(saved.version, 1)
  assert.equal(saved.state.pinHash, '1509442')
  assert.equal(saved.state.gdriveConnected, false)
  assert.equal(saved.state.syncPassword, undefined)
  assert.equal(saved.state.lastSyncAt, undefined)
  assert.deepEqual(saved.state.notificationCategories, { tasks: true, money: true, prayer: false })
  useSettingsStore.getState().setGDriveConnected({ email: 'a@example.test' })
  useSettingsStore.persist.rehydrate()
  assert.equal(useSettingsStore.getState().gdriveConnected, true)
  useSettingsStore.getState().update({ lastVerifiedBackupAt: '2026-01-01', syncPassword: 'never-export-this' })
  assert.ok(!localStorage.getItem('selfsync-settings').includes('never-export-this'))
  useSettingsStore.getState().setGDriveConnected({ email: 'b@example.test' })
  assert.equal(useSettingsStore.getState().lastVerifiedBackupAt, undefined)
})

test('unreadable settings fail closed without rewriting or removing the original bytes', () => {
  for (const raw of ['bad JSON', '{}', '{"state":null}', '{"state":{"pinEnabled":"no"}}', '{"version":29,"state":{"pinEnabled":true}}']) {
    localStorage.setItem('selfsync-settings', raw)
    assert.equal(freshSettings().useSettingsStore.getState()._hydrated, false)
    assert.equal(localStorage.getItem('selfsync-settings'), raw)
  }
})

test('out-of-space enrollment never presents a temporary in-memory PIN as saved', () => {
  const { useSettingsStore, saveAppLock } = freshSettings()
  const write = localStorage.setItem
  try {
    localStorage.setItem = () => { throw new Error('storage full') }
    assert.throws(() => saveAppLock({ pinEnabled: true, pinHash: 'fixture', biometricLockEnabled: false, autoLockEnabled: true }), /storage full/)
    assert.equal(useSettingsStore.getState().pinEnabled, false)
  } finally { localStorage.setItem = write }
})
