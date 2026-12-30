'use strict'

// Two synthetic Android phones and one in-memory Google Drive, against npm run build's out/. No real account or network.
// Needs a build with both public Google client IDs; otherwise Drive is off and the script says it was skipped.
// Optional --screenshots=<folder> saves the backup screens.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { chromium } = require('playwright-core')
const { loadEnvConfig } = require('@next/env')
const { clientId } = require('../src/lib/sync/googleProject.cjs')

const root = path.resolve(__dirname, '../out')
const mime = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml' }
const account = 'owner@example.test', password = 'আমার গোপন চাবি 2026'
const shots = process.argv.find(arg => arg.startsWith('--screenshots='))?.slice('--screenshots='.length)

const money = { transactions: [{ id: 'rent', type: 'expense', amount: 8500.5, category: 'rent', date: '2026-11-03', createdAt: '2026-11-03T04:00:00.000Z', status: 'completed', isRecurring: false, walletId: 'default' }],
  loans: [], budgets: [{ month: '2026-11', salary: 0, budgets: { rent: 9000 } }], savingsGoals: [], subscriptions: [], insights: [], categoryLimits: [], recurringTemplates: [], assets: [], netWorthHistory: [],
  wallets: [{ id: 'default', name: 'Cash', type: 'cash', balance: 41234.75, currency: 'BDT', color: '#10b981', icon: '💵', isDefault: true }] }
const records = language => ({
  'selfsync-settings': { version: 1, state: { language, theme: 'light' } },
  'selfsync-money-v2': { version: 0, state: money },
  'az-notes': [{ id: 'n1', type: 'text', title: 'ঠিকানা', body: 'বাসা ১২, রোড ৫', category: 'personal', tags: [], pinned: false, createdAt: 1, updatedAt: 1 }],
  'namaz-prayer-logs': { version: 0, state: { logs: { '2026-11-03': { fajr: { status: 'jamaat', markedAt: 5 } } } } },
  'selfsync_market_prefs_v1': { version: 1, marketId: null, favorites: [], basket: { rice: { unit: 'kg', quantity: '5', shopPrice: '72' } } },
})

async function main() {
  loadEnvConfig(path.resolve(__dirname, '..'), false)
  assert.ok(fs.existsSync(path.join(root, 'index.html')), 'Run npm run build first')
  if (!clientId(process.env.NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID, 'web') || !clientId(process.env.NEXT_PUBLIC_GOOGLE_ANDROID_CLIENT_ID, 'android')) {
    console.log('SKIP: Drive backup is off in a build without Google client IDs'); return
  }
  const server = http.createServer((req, res) => {
    let file = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname))
    try {
      if (!file.startsWith(root)) throw new Error()
      if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html')
      res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' }).end(fs.readFileSync(file))
    } catch { res.writeHead(404).end() }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  const drive = { files: new Map(), down: false, unexpected: [], deleted: [] }
  let browser

  async function phone(name, seed, width) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, hasTouch: true, timezoneId: 'Asia/Dhaka', reducedMotion: 'reduce', serviceWorkers: 'block' })
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url())
      if (url.origin === origin || !/^https?:$/.test(url.protocol)) return route.continue()
      if (url.host !== 'www.googleapis.com') { drive.unexpected.push(url.host); return route.abort() }
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      assert.match(request.headers().authorization, /^Bearer synthetic-/)
      const json = body => route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify(body) })
      if (url.pathname === '/oauth2/v3/userinfo') return json({ sub: '1', email: account, email_verified: true })
      if (drive.down) return route.fulfill({ status: 503, headers, body: '{}' })
      if (url.pathname === '/upload/drive/v3/files') {
        const [, meta, body] = request.postData().split(/\r\n\r\n/)
        const id = `file-${drive.files.size + drive.deleted.length + 1}`
        const file = { id, name: JSON.parse(meta.split('\r\n--')[0]).name, modifiedTime: new Date().toISOString() }
        drive.files.set(id, { file, raw: body.slice(0, body.lastIndexOf('\r\n--')) })
        return json(file)
      }
      const id = url.pathname.split('/files/')[1]
      if (!id) return json({ files: [...drive.files.values()].map(f => ({ ...f.file, size: String(f.raw.length) })).reverse() })
      if (request.method() === 'DELETE') { drive.deleted.push(id); drive.files.delete(id); return route.fulfill({ status: 204, headers }) }
      return route.fulfill({ status: 200, headers, contentType: 'application/json', body: drive.files.get(id).raw })
    })
    await context.addInitScript(({ seed, name, account }) => {
      window.CapacitorCustomPlatform = { name: 'android' }
      const calls = () => JSON.parse(sessionStorage.getItem('google-calls') || '[]')
      window.Capacitor = {
        PluginHeaders: [{ name: 'GoogleAuth', methods: ['initialize', 'signIn', 'refresh', 'signOut'].map(name => ({ name, rtype: 'promise' })) }],
        async nativePromise(plugin, method) {
          if (plugin !== 'GoogleAuth') throw new Error('Not in this fixture')
          sessionStorage.setItem('google-calls', JSON.stringify([...calls(), method]))
          const auth = { accessToken: `synthetic-${name}`, expires: Math.floor(Date.now() / 1000) + 3000 }
          if (method === 'signIn') return { email: account, name: 'Owner', authentication: auth }
          if (method === 'refresh') { if (!calls().includes('signIn')) throw new Error('User not logged in.'); return auth }
          return {}
        },
      }
      if (sessionStorage.getItem('seeded')) return
      sessionStorage.setItem('seeded', '1')
      for (const [key, value] of Object.entries(seed)) localStorage.setItem(key, JSON.stringify(value))
    }, { seed, name, account })
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    page.on('pageerror', error => { throw error })
    return { page, context, calls: () => page.evaluate(() => JSON.parse(sessionStorage.getItem('google-calls') || '[]')) }
  }
  const contents = page => page.evaluate(() => Object.fromEntries(['selfsync-money-v2', 'az-notes', 'namaz-prayer-logs', 'selfsync_market_prefs_v1'].map(k => [k, JSON.parse(localStorage.getItem(k))])))
  const shoot = async (page, name) => {
    const wide = await page.evaluate(() => Array.from(document.querySelectorAll('.st-cloud-card *, [role=dialog] *, .cloud-stale *')).filter(el => el.getBoundingClientRect().right > innerWidth + 1).map(el => el.textContent.slice(0, 40)))
    assert.deepEqual(wide, [], `${name}: content past the right edge`)
    if (shots) await page.screenshot({ path: path.join(shots, `cloud-${name}.png`) })
  }
  const card = page => page.locator('.st-cloud-card')

  try {
    browser = await chromium.launch()
    // Phone A: connect, turn on, change something, leave, come back.
    const a = await phone('a', records('en'), 390)
    await a.page.goto(`${origin}/settings/?section=cloud`)
    await card(a.page).getByRole('button', { name: 'Connect Google Drive', exact: true }).click()
    await card(a.page).getByRole('button', { name: 'Turn On Automatic Backup', exact: true }).click()
    const setup = a.page.getByRole('dialog', { name: 'Automatic Backup', exact: true })
    const turnOn = setup.getByRole('button', { name: 'Turn On and Back Up Now', exact: true })
    await setup.getByLabel('Backup password (at least 8 characters)').fill(password)
    await setup.getByLabel('Repeat backup password').fill('something else')
    assert.equal(await turnOn.isEnabled(), false)
    await setup.getByLabel('Repeat backup password').fill(password)
    await shoot(a.page, 'setup')
    await turnOn.click()
    await setup.getByText(/matches this phone/).waitFor()
    await setup.getByRole('button', { name: 'Done', exact: true }).click()
    await card(a.page).getByText('Everything is backed up', { exact: true }).waitFor()
    await shoot(a.page, 'saved')
    assert.equal(drive.files.size, 1)
    for (const { raw } of drive.files.values()) assert.doesNotMatch(raw, /rent|balance|owner@|চাবি/, 'Drive must only receive ciphertext')
    assert.ok(!(await a.page.evaluate(() => JSON.stringify({ ...localStorage }))).includes(password), 'The password must not be stored')

    await a.page.goto(`${origin}/tasks/`)
    await a.page.getByRole('button', { name: /add.*task|new task/i }).first().waitFor()
    await a.page.evaluate(() => {
      const wrapper = JSON.parse(localStorage.getItem('az-notes'))
      localStorage.setItem('az-notes', JSON.stringify([{ ...wrapper[0], id: 'n2', title: 'Added later' }, ...wrapper]))
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    for (let i = 0; i < 75 && drive.files.size < 2; i++) await a.page.waitForTimeout(200)
    assert.equal(drive.files.size, 2, 'Leaving the app must send the change from any page')
    assert.equal((await a.calls()).filter(c => c === 'signIn').length, 1, 'A restarted app must renew without asking again')
    assert.ok((await a.calls()).includes('refresh'))
    const source = await contents(a.page)

    // Phone B: a new phone finds and restores exactly that copy.
    const b = await phone('b', { 'selfsync-settings': { version: 1, state: { language: 'bn', theme: 'dark' } } }, 320)
    await b.page.goto(`${origin}/home/`)
    await b.page.getByRole('link', { name: /আগের তথ্য ফেরান/ }).click()
    await card(b.page).getByRole('button', { name: 'গুগল ড্রাইভ সংযোগ করুন', exact: true }).click()
    await card(b.page).getByText(/আপনার আগের ব্যাকআপ পাওয়া গেছে/).waitFor()
    await shoot(b.page, 'found-bn')
    await card(b.page).getByRole('button', { name: 'আগের তথ্য ফেরান', exact: true }).click()
    const list = b.page.getByRole('dialog', { name: 'ড্রাইভ ব্যাকআপের তালিকা', exact: true })
    await list.getByText(/অন্য ফোন বা আগের ইনস্টল/).first().waitFor()
    await shoot(b.page, 'list-bn')
    await list.getByRole('button', { name: 'রিস্টোরের প্রিভিউ', exact: true }).first().click()
    const unlock = list.getByRole('button', { name: /খুলে দেখুন/ }), field = list.locator('input[type=password]')
    await field.fill('ভুল পাসওয়ার্ড'); await unlock.click()
    await list.getByText(/Cannot unlock|খোলা যায়নি/).waitFor()
    await field.fill(password); await unlock.click()
    await list.getByText(/হুবহু কপি বসানোই ঠিক/).waitFor()
    assert.equal(await list.getByRole('radio').nth(1).isChecked(), true, 'An exact copy is preselected on a phone without records')
    await shoot(b.page, 'review-bn')
    await Promise.all([b.page.waitForEvent('load'), list.getByRole('button', { name: /প্রতিস্থাপন নিশ্চিত করুন/ }).click()])
    assert.deepEqual(await contents(b.page), source, 'The new phone must hold exactly what the old phone sent')
    await b.page.goto(`${origin}/money/`)
    await b.page.getByText(/41,234\.75|৪১,২৩৪\.৭৫/).first().waitFor()
    assert.equal(drive.files.size, 2, 'Restoring must not change the copies in Drive')

    // Drive stops working: the app must say so, not look protected.
    drive.down = true
    await a.page.evaluate(() => { const rows = JSON.parse(localStorage.getItem('az-notes')); rows[0].title = 'Not sent'; localStorage.setItem('az-notes', JSON.stringify(rows)) })
    await a.page.goto(`${origin}/settings/?section=cloud`)
    await card(a.page).getByRole('button', { name: 'Back Up Now', exact: true }).click()
    await card(a.page).getByText('Backup is not up to date', { exact: true }).waitFor()
    await shoot(a.page, 'failed')
    await a.page.evaluate(() => { const s = JSON.parse(localStorage.getItem('selfsync-cloud-backup-v1')); s.unsavedSince = new Date(Date.now() - 3 * 86400000).toISOString(); localStorage.setItem('selfsync-cloud-backup-v1', JSON.stringify(s)) })
    await a.page.goto(`${origin}/home/`)
    await a.page.getByText(/Changes from the last 3 days are not in Drive/).waitFor()
    await shoot(a.page, 'stale')
    drive.down = false
    await a.page.getByRole('link', { name: 'Fix', exact: true }).click()
    await card(a.page).getByRole('button', { name: 'Back Up Now', exact: true }).click()
    await card(a.page).getByText('Everything is backed up', { exact: true }).waitFor()
    assert.equal(drive.files.size, 3)
    await card(a.page).getByRole('button', { name: 'Turn Off and Disconnect', exact: true }).click()
    await card(a.page).getByRole('button', { name: 'Connect Google Drive', exact: true }).waitFor()
    assert.equal(drive.files.size, 3, 'Turning off keeps the copies')
    assert.deepEqual(drive.unexpected, [])
    console.log('PASS: automatic encrypted Drive backup, silent renewal, exact restore on a second phone, and visible failures')
  } finally { if (browser) await browser.close(); server.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
