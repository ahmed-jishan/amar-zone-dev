const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { chromium } = require('playwright-core')
const { loadEnvConfig } = require('@next/env')
const { clientId } = require('../src/lib/sync/googleProject.cjs')

const root = path.resolve(__dirname, '../out')
const mime = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.txt': 'text/plain', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg' }

async function main() {
  loadEnvConfig(path.resolve(__dirname, '..'), false)
  const expectWebGmail = Boolean(clientId(process.env.NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID, 'web'))
  const expectAndroidGmail = Boolean(clientId(process.env.NEXT_PUBLIC_GOOGLE_ANDROID_CLIENT_ID, 'android'))
  assert.ok(fs.existsSync(path.join(root, 'index.html')), 'Run npm run build first')
  const server = http.createServer((req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost')
      const name = decodeURIComponent(url.pathname)
      let file = path.resolve(root, `.${name}`)
      if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(404).end(); return }
      if (fs.statSync(file).isDirectory()) {
        if (!name.endsWith('/')) { res.writeHead(308, { Location: name + '/' + url.search }).end(); return }
        file = path.join(file, 'index.html')
      }
      res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' })
      fs.createReadStream(file).on('error', () => res.destroy()).pipe(res)
    } catch { res.writeHead(404).end() }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  let browser
  const base = { 'selfsync-settings': JSON.stringify({ version: 1, state: { language: 'en' } }) }
  const pageErrors = []
  async function open(width, seed, android = false, timezoneId = 'Asia/Dhaka') {
    const context = await browser.newContext({ viewport: { width, height: 844 }, hasTouch: width < 600, timezoneId, reducedMotion: 'reduce', serviceWorkers: 'block' })
    const external = new Set()
    await context.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin === origin || !/^https?:$/.test(url.protocol)) return route.continue()
      external.add(url.host)
      return route.abort()
    })
    await context.addInitScript(({ values, android }) => {
      if (android) window.CapacitorCustomPlatform = { name: 'android' }
      if (location.protocol !== 'http:') return
      for (const [k, v] of Object.entries(values)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v)
    }, { values: seed, android })
    const page = await context.newPage()
    page.setDefaultTimeout(20000)
    page.on('pageerror', error => pageErrors.push(`${new URL(page.url()).pathname}: ${error.message}`))
    return { page, context, external }
  }
  async function fileDialog(page, action) {
    await page.goto(origin + '/settings/', { waitUntil: 'domcontentloaded' })
    const section = page.locator('#st-section-data')
    const toggle = section.locator('button[aria-controls="st-body-data"]')
    await toggle.waitFor()
    if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click()
    await section.getByText(action, { exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'File Backup' })
    await dialog.waitFor()
    return dialog
  }
  async function dockMaterial(page) {
    return page.locator('nav.shell-nav .shell-dock').evaluate(el => {
      const { backgroundColor, backgroundImage, backdropFilter, borderRadius, boxShadow } = getComputedStyle(el)
      return { backgroundColor, backgroundImage, backdropFilter, borderRadius, boxShadow }
    })
  }
  async function assertTransparentHeader(page) {
    const paints = await page.locator('.shell-bar, .shell-masthead, .shell-header-toggle').evaluateAll(nodes => {
      const styles = nodes.map(el => getComputedStyle(el))
      styles.push(getComputedStyle(nodes.find(el => el.matches('.shell-header-toggle')), '::before'))
      return styles.map(({ backgroundColor, backgroundImage, backdropFilter, boxShadow }) => [backgroundColor, backgroundImage, backdropFilter, boxShadow])
    })
    for (const paint of paints) assert.deepEqual(paint, ['rgba(0, 0, 0, 0)', 'none', 'none', 'none'], 'Shared header should not paint a separate surface')
  }
  async function assertHeaderReflow(page, selector, startsExpanded = true) {
    const leading = page.locator(`.shell-content ${selector}`).first()
    const toggle = page.locator('.shell-header-toggle')
    const scroller = page.locator('.shell-content')
    const label = `${new URL(page.url()).pathname}${new URL(page.url()).search} at ${page.viewportSize().width}px`
    await leading.waitFor()
    const measure = () => leading.evaluate(async row => {
      await new Promise(requestAnimationFrame)
      const shell = row.closest('.app-shell')
      const port = row.closest('.shell-content')
      const button = shell.querySelector('.shell-header-toggle')
      const hit = button.getBoundingClientRect()
      return { state: shell.dataset.header, expanded: button.getAttribute('aria-expanded'), masthead: !shell.querySelector('.shell-masthead').hidden,
        headerBottom: shell.querySelector('.shell-bar').getBoundingClientRect().bottom, top: row.getBoundingClientRect().top,
        padding: parseFloat(getComputedStyle(port).paddingTop), pinned: getComputedStyle(row).position === 'sticky',
        scroll: port.scrollTop, range: port.scrollHeight - port.clientHeight,
        toggleReachable: document.elementFromPoint(hit.x + hit.width / 2, hit.y + hit.height / 2)?.closest('button') === button }
    })
    async function confirm(expanded) {
      await page.waitForFunction(expected => {
        const port = document.querySelector('.shell-content')
        const bar = document.querySelector('.shell-bar')
        if (!port || !bar || bar.querySelector('.shell-header-toggle')?.getAttribute('aria-expanded') !== String(expected)) return false
        const bounds = bar.getBoundingClientRect(), style = getComputedStyle(bar)
        const compact = parseFloat(style.getPropertyValue('--shell-reveal-height')) + parseFloat(style.paddingTop)
        const settled = expected ? bounds.height >= compact + 12 : Math.abs(bounds.height - compact) <= 1
        return settled && Math.abs(parseFloat(getComputedStyle(port).paddingTop) - bounds.bottom) <= 1
      }, expanded)
      const actual = await measure()
      assert.equal(actual.state, expanded ? 'expanded' : 'collapsed', label)
      assert.equal(actual.expanded, String(expanded), label)
      assert.equal(actual.masthead, expanded, label)
      assert.ok(actual.toggleReachable && Math.abs(actual.padding - actual.headerBottom) <= 1 && actual.top >= actual.headerBottom - 1 && actual.top <= actual.headerBottom + 14,
        `The leading bar should sit just below the usable header on ${label}: ${JSON.stringify(actual)}`)
      return actual
    }
    function compare(open, closed) {
      assert.ok(open.headerBottom - closed.headerBottom >= 12 && Math.abs((open.top - closed.top) - (open.headerBottom - closed.headerBottom)) <= 2,
        `The leading bar must reclaim the masthead space on ${label}: ${JSON.stringify({ open, closed })}`)
    }
    const first = await confirm(startsExpanded)
    await toggle.click()
    const second = await confirm(!startsExpanded)
    compare(...(startsExpanded ? [first, second] : [second, first]))
    await toggle.click()
    await confirm(startsExpanded)
    if (first.pinned && first.range >= 150) {
      await scroller.evaluate(el => { el.scrollTop = 120 })
      const scrolled = await confirm(startsExpanded)
      await toggle.click()
      const shifted = await confirm(!startsExpanded)
      compare(...(startsExpanded ? [scrolled, shifted] : [shifted, scrolled]))
      assert.ok(shifted.scroll >= 80, `Toggling must not jump back to the beginning on ${label}`)
      await toggle.click()
      await scroller.evaluate(el => { el.scrollTop = 0 })
    }
    await assertTransparentHeader(page)
  }
  async function personalSurface(page, tool, heading) {
    const root = page.locator(`.home-root[data-tool="${tool}"]`)
    await root.getByRole('heading', { name: heading, level: 1, exact: true }).waitFor()
    await root.locator('.tool-glass:visible').first().waitFor()
    return root.evaluate(async el => {
      const scroller = el.closest('.shell-content')
      // Reduced motion still runs a one-frame colour transition; read the settled canvas.
      await Promise.all(scroller.getAnimations().map(animation => animation.finished.catch(() => {})))
      const intro = el.querySelector('.tool-hero')
      const hero = getComputedStyle(intro)
      return { canvas: getComputedStyle(scroller).backgroundColor, blur: hero.backdropFilter, motion: hero.animationName,
        fits: scroller.scrollWidth <= scroller.clientWidth + 1,
        heroClear: el.querySelector('.today-tabs').getBoundingClientRect().bottom <= intro.getBoundingClientRect().top + 1 }
    })
  }
  try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.SELFSYNC_CHROMIUM_PATH || undefined })
    console.log('Chromium', browser.version(), '| no live accounts or external traffic')
    const startup = await open(320, base, true)
    let releaseStartup
    const startupGate = new Promise(resolve => { releaseStartup = resolve })
    await startup.context.route(`${origin}/_next/static/**`, async route => {
      if (new URL(route.request().url()).pathname.endsWith('.js')) await startupGate
      await route.fallback()
    })
    try {
      await startup.page.goto(`${origin}/home/`, { waitUntil: 'commit' })
      const intro = startup.page.getByRole('main', { name: 'SelfSync', exact: true })
      await intro.waitFor()
      assert.equal(await intro.getAttribute('aria-busy'), 'true')
      await intro.locator('.shell-startup-mark svg').waitFor()
      await startup.page.waitForFunction(() => {
        const el = document.querySelector('.shell-startup')
        return el && getComputedStyle(el).backgroundColor === 'rgb(16, 40, 34)'
      })
      assert.equal(await startup.page.locator('nav.shell-nav').count(), 0, 'Private content must not render before the startup gate')
      releaseStartup()
      await startup.page.locator('nav.shell-nav').waitFor()
      await intro.waitFor({ state: 'hidden' })
      await startup.page.reload({ waitUntil: 'domcontentloaded' })
      await startup.page.locator('nav.shell-nav').waitFor()
      await intro.waitFor({ state: 'hidden' })
      assert.deepEqual([...startup.external], [])
    } finally {
      releaseStartup()
      await startup.context.close()
    }
    console.log('PASS: branded intro before hydration, private navigation after handoff, and clean reload')
    const phone = await open(390, base)
    const p = phone.page
    await p.goto(origin + '/', { waitUntil: 'domcontentloaded' })
    await p.getByRole('heading', { name: 'Today', exact: true }).waitFor()
    await p.locator('[data-dayline] .rhythm-hero').waitFor()
    assert.deepEqual([...phone.external], [], 'A fresh Today screen must not contact providers')
    const todayDock = await dockMaterial(p)
    const masthead = p.locator('.shell-masthead')
    await masthead.getByRole('link', { name: 'SelfSync', exact: true }).waitFor()
    await masthead.getByRole('link', { name: 'Mail', exact: true }).waitFor()
    const searchTool = masthead.getByRole('button', { name: 'Search the app', exact: true })
    const bellTool = masthead.getByRole('button', { name: 'Notifications', exact: true })
    await bellTool.waitFor()
    await assertTransparentHeader(p)
    assert.equal(await masthead.locator('.shell-alert-dot').count(), 0, 'Do not show a reminder marker with no reminders')
    assert.ok(await masthead.locator('a,button').evaluateAll(controls => controls.every(control => {
      const box = control.getBoundingClientRect()
      return box.width >= 44 && box.height >= 44
    })))
    assert.ok(await p.locator('.shell-bar').evaluate(bar => {
      const scroller = bar.parentElement.querySelector('.shell-content')
      const bounds = bar.getBoundingClientRect()
      return scroller.getBoundingClientRect().top < bounds.bottom && parseFloat(getComputedStyle(scroller).paddingTop) >= bounds.height
    }), 'The header must float over the viewport without covering its first controls')
    assert.ok(await p.locator('.rhythm-heading').evaluate(heading => {
      const tabs = heading.closest('.today-sheet').querySelector('.today-tabs').getBoundingClientRect()
      return tabs.bottom <= heading.getBoundingClientRect().top
    }), 'The Today tab bar must not cover the heading or first card at the top of the page')
    await assertHeaderReflow(p, '.today-tabs')
    await searchTool.click()
    const searchDialog = p.getByRole('dialog', { name: 'Search the app', exact: true })
    await searchDialog.getByRole('searchbox').waitFor()
    assert.equal(await searchTool.getAttribute('aria-expanded'), 'true')
    await p.keyboard.press('Escape')
    await searchDialog.waitFor({ state: 'hidden' })
    assert.equal(await searchTool.evaluate(el => el === document.activeElement), true)
    await bellTool.click()
    const alertDialog = p.getByRole('dialog', { name: 'Notification center', exact: true })
    await alertDialog.waitFor()
    await masthead.locator('.shell-bell[aria-expanded="true"]').waitFor()
    await alertDialog.getByRole('button', { name: 'Close notifications', exact: true }).click()
    await alertDialog.waitFor({ state: 'hidden' })
    await masthead.locator('.shell-bell[aria-expanded="false"]').waitFor()
    assert.equal(await bellTool.evaluate(el => el === document.activeElement), true)
    console.log('PASS: shared masthead hit targets, accessible tools, and focus return')
    await p.getByRole('link', { name: 'Add task', exact: true }).click()
    const task = p.getByRole('dialog', { name: 'Create new task' })
    await task.getByLabel('Task title').fill('Browser acceptance task today')
    await task.getByRole('button', { name: 'Add Task', exact: true }).click()
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('selfsync-tasks') || '{}').state?.tasks.some(t => t.title === 'Browser acceptance task'))
    await p.reload()
    await p.getByText('Browser acceptance task', { exact: true }).first().waitFor()
    await p.locator('nav.shell-nav').getByRole('link', { name: 'Today', exact: true }).click()
    const done = p.getByRole('button', { name: 'Complete: Browser acceptance task', exact: true })
    await done.click()
    await p.getByText('Browser acceptance task: completed.', { exact: true }).waitFor()
    assert.equal(await done.count(), 0)
    assert.equal(await p.evaluate(() => document.activeElement.id), 'today-tasks')
    await p.getByRole('button', { name: 'Undo completion', exact: true }).click()
    await done.waitFor()
    await p.getByRole('button', { name: 'Start focus', exact: true }).click()
    const focus = p.getByRole('region', { name: 'Focus session' })
    await focus.waitFor()
    const getSession = () => p.evaluate(() => JSON.parse(localStorage.getItem('selfsync-tasks')).state.focusedTask.sessions.at(-1))
    const session = await getSession()
    await p.locator('nav.shell-nav').getByRole('link', { name: 'Today', exact: true }).click()
    assert.equal(await done.isDisabled(), true)
    await p.getByRole('link', { name: 'Open current focus', exact: true }).click()
    await focus.waitFor()
    assert.deepEqual(await getSession(), session)
    await focus.getByRole('button', { name: 'Finish', exact: true }).click()
    await p.locator('nav.shell-nav').getByRole('link', { name: 'Today', exact: true }).click()
    await p.getByRole('link', { name: 'Log expense' }).click()
    const expense = p.getByRole('dialog').filter({ has: p.locator('input[inputmode="decimal"]') })
    await expense.locator('input[inputmode="decimal"]').fill('0')
    await expense.locator('[type="submit"]').click()
    await expense.getByRole('alert').waitFor()
    await expense.getByRole('button', { name: 'Income', exact: true }).click()
    await expense.locator('input[inputmode="decimal"]').fill('100')
    await expense.getByPlaceholder('Optional', { exact: true }).fill('Browser opening income')
    await expense.locator('[type="submit"]').click()
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('selfsync-money-v2') || '{}').state?.wallets.find(w => w.id === 'default')?.balance === 100)
    await p.locator('nav.shell-nav').getByRole('link', { name: 'Today', exact: true }).click()
    await p.getByRole('link', { name: 'Log expense' }).click()
    await expense.locator('input[inputmode="decimal"]').fill('70.50')
    await expense.getByPlaceholder('Optional', { exact: true }).fill('Browser expense')
    await expense.locator('[type="submit"]').click()
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('selfsync-money-v2') || '{}').state?.transactions.some(t => t.note === 'Browser expense' && t.amount === 70.5))
    assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('selfsync-money-v2')).state.wallets.find(w => w.id === 'default').balance), 29.5)
    console.log('PASS: default Dayline, safe focus, completion undo, persisted task and expense validation')

    const marketUrl = process.env.NEXT_PUBLIC_MARKET_FEED_URL?.trim()
      ? new URL(process.env.NEXT_PUBLIC_MARKET_FEED_URL.trim()).href : `${origin}/market-prices.json`
    const reviewed = new Date(Date.now() - 60_000)
    const dhakaDate = date => date.toLocaleDateString('sv-SE', { timeZone: 'Asia/Dhaka' })
    const daily = {
      kind: 'retail', marketId: 'test-market', observedOn: dhakaDate(reviewed),
      sourceUrl: 'https://market.dam.gov.bd/market_daily_price_report',
      prices: [{ id: 'farm-eggs-red', unit: 'four', lowPaisa: 5000, highPaisa: 5400 }],
    }
    const snapshot = {
      version: 1, publishedAt: reviewed.toISOString(),
      markets: [
        { id: 'test-market', nameBn: 'Test market', nameEn: 'Test market', districtBn: 'Test district', districtEn: 'Test district' },
        { id: 'unreported-market', nameBn: 'Unreported market', nameEn: 'Unreported market', districtBn: 'Test district', districtEn: 'Test district' },
      ],
      retailReports: [daily, { ...daily, observedOn: dhakaDate(new Date(+reviewed - 7 * 86_400_000)) }],
      metals: { effectiveOn: null, verifiedAt: reviewed.toISOString(), sourceUrl: 'https://www.bajus.org/gold-price', prices: [{ id: 'gold-22', paisaPerGram: 1_000_000 }] },
    }
    let feedRequests = 0
    let payload = { version: 1, publishedAt: null, markets: [], retailReports: [], metals: null }
    await p.route(url => url.href === marketUrl, route => {
      feedRequests++
      return payload ? route.fulfill({ json: payload, headers: { 'Access-Control-Allow-Origin': '*' } }) : route.abort()
    })
    const moneyBeforeMarket = await p.evaluate(() => localStorage.getItem('selfsync-money-v2'))
    await p.getByRole('link', { name: 'Market prices', exact: true }).click()
    await p.getByRole('heading', { name: 'Market prices', level: 1 }).waitFor()
    await p.getByText('No published price feed is connected yet.', { exact: true }).waitFor()
    assert.equal(await p.getByRole('link', { name: 'DAM source report' }).getAttribute('href'), daily.sourceUrl)
    await p.getByRole('button', { name: 'Add to shopping list: Potatoes', exact: true }).click()
    await p.getByRole('button', { name: 'Add to shopping list: Local onions', exact: true }).click()
    await p.getByRole('button', { name: 'Shopping list', exact: true }).click()
    const potato = p.locator('.market-basket-row').filter({ has: p.getByRole('heading', { name: 'Potatoes', exact: true }) })
    await potato.getByLabel('Quantity', { exact: true }).fill('২')
    await potato.getByLabel('Your shop price per unit (BDT)', { exact: true }).fill('30.50')
    await p.getByText('Incomplete estimate', { exact: true }).waitFor()
    await p.getByText('1/2 items priced; 1 using your prices', { exact: true }).waitFor()
    assert.equal(await p.locator('.market-total strong').textContent(), '৳61')

    payload = snapshot
    await p.getByRole('button', { name: 'Refresh prices', exact: true }).click()
    await p.getByText('Sources and dates are shown with each report.', { exact: true }).waitFor()
    await p.getByRole('button', { name: 'Essentials', exact: true }).click()
    await p.getByLabel('Choose a market').selectOption('test-market')
    await p.getByLabel('Find a product').fill('ডিম')
    const eggs = p.locator('.market-grid .market-row').filter({ has: p.getByRole('heading', { name: 'Farm eggs (brown)', exact: true }) })
    assert.equal(await eggs.locator('.market-quote strong').textContent(), '৳50–৳54')
    await eggs.getByText('Compare previous prices', { exact: true }).click()
    await eggs.getByText(/7 days earlier:/).waitFor()
    await eggs.getByRole('button', { name: 'Watch: Farm eggs (brown)', exact: true }).click()
    await p.getByLabel('Choose a market').selectOption('unreported-market')
    await eggs.getByText('Price unavailable', { exact: true }).waitFor()
    await p.getByLabel('Choose a market').selectOption('test-market')

    await p.getByRole('button', { name: 'Gold & silver', exact: true }).click()
    await p.getByText(/Effective date not stated/).waitFor()
    await p.getByRole('link', { name: 'BAJUS official prices' }).waitFor()
    await p.getByRole('button', { name: 'Jewellery quotes', exact: true }).click()
    for (const [field, value] of [['Metal weight (gram)', '2'], ['Base price per gram (BDT)', '5000'], ['Making charge (BDT)', '500'], ['VAT (BDT)', '250'], ['Stone charge (BDT)', '0']]) {
      await p.getByLabel(field, { exact: true }).fill(value)
    }
    assert.equal(await p.locator('.market-total strong').textContent(), '৳10,750')

    payload = null
    await p.getByRole('button', { name: 'Refresh prices', exact: true }).click()
    await p.getByText('Could not verify an update. Showing the last saved report.', { exact: true }).waitFor()
    await p.getByRole('button', { name: 'Essentials', exact: true }).click()
    await p.getByText('Older report', { exact: true }).waitFor()
    await p.reload()
    await p.getByText('Could not verify an update. Showing the last saved report.', { exact: true }).waitFor()
    assert.equal(await p.getByLabel('Choose a market').inputValue(), 'test-market')
    assert.equal(await eggs.getByRole('button', { name: 'Watch: Farm eggs (brown)', exact: true }).getAttribute('aria-pressed'), 'true')
    await p.getByRole('button', { name: 'Shopping list', exact: true }).click()
    assert.equal(await potato.getByLabel('Quantity', { exact: true }).inputValue(), '২')
    assert.equal(await p.evaluate(() => localStorage.getItem('selfsync-money-v2')), moneyBeforeMarket)
    const readsBeforeToday = feedRequests
    await p.locator('nav.shell-nav').getByRole('link', { name: 'Today', exact: true }).click()
    await p.getByText('Last saved prices. Open Market to refresh.', { exact: true }).waitFor()
    await p.locator('.today-card').filter({ has: p.getByRole('link', { name: 'Open market', exact: true }) }).getByText('Farm eggs (brown)', { exact: true }).waitFor()
    assert.equal(feedRequests, readsBeforeToday, 'Today must not refresh market data')
    console.log('PASS: market sources, partial basket, no ledger writes, exact history, saved watchlist, jewellery and failed-refresh fallback')

    const catalogProfile = await open(390, base)
    const cataloguePage = catalogProfile.page
    await cataloguePage.clock.install({ time: new Date('2026-12-03T06:00:00Z') })
    const image = await require('sharp')({ create: { width: 8, height: 6, channels: 3, background: '#8f9e5d' } }).png().toBuffer()
    await cataloguePage.route('**/market-images/proof-photo.png', route => route.fulfill({ contentType: 'image/png', body: image }))
    const makeCatalogue = (paisa, minute) => ({
      version: 2, publishedAt: `2026-12-03T05:${minute + 1}:00Z`, markets: snapshot.markets, metals: null,
      categories: [{ id: 'seasonal', bn: 'মৌসুমি ফসল', en: 'Seasonal harvest' }],
      products: [{ id: 'item-field-okra', bn: 'মাঠের ঢেঁড়স', en: 'Field okra', categoryId: 'seasonal', units: ['kg'], imageUrl: '/market-images/proof-photo.png' }],
      retailReports: [{ ...daily, observedOn: '2026-12-03', observedAt: `2026-12-03T05:${minute}:00Z`,
        prices: [{ id: 'item-field-okra', unit: 'kg', lowPaisa: paisa, highPaisa: paisa }] }],
    })
    let cataloguePayload = makeCatalogue(2000, 20)
    let catalogueRequests = 0
    await cataloguePage.route(url => url.href === marketUrl, route => {
      catalogueRequests++
      return route.fulfill({ json: cataloguePayload, headers: { 'Access-Control-Allow-Origin': '*' } })
    })
    await cataloguePage.goto(`${origin}/market/`)
    await cataloguePage.getByLabel('Choose a market').selectOption('test-market')
    await cataloguePage.getByRole('button', { name: 'Seasonal harvest', exact: true }).click()
    const okra = cataloguePage.locator('.market-product').filter({ has: cataloguePage.getByRole('heading', { name: 'Field okra', exact: true }) })
    await okra.getByText('৳20', { exact: true }).waitFor()
    await okra.getByText('Publisher image', { exact: true }).waitFor()
    await cataloguePage.waitForFunction(() => [...document.querySelectorAll('.market-product-image img')].some(img => img.complete && img.naturalWidth === 8))
    assert.equal(await okra.locator('img').getAttribute('referrerpolicy'), 'no-referrer')
    const checks = catalogueRequests
    cataloguePayload = makeCatalogue(2500, 30)
    await cataloguePage.clock.fastForward(301_000)
    await okra.getByText('৳25', { exact: true }).waitFor()
    await okra.getByText('Price rose', { exact: true }).waitFor()
    assert.equal(catalogueRequests, checks + 1, 'One automatic foreground check per interval')
    cataloguePayload = makeCatalogue(1800, 40)
    await cataloguePage.clock.fastForward(301_000)
    await okra.getByText('৳18', { exact: true }).waitFor()
    await okra.getByText('Price fell', { exact: true }).waitFor()
    await okra.getByRole('button', { name: 'Watch: Field okra', exact: true }).click()
    await okra.getByRole('button', { name: 'Add to shopping list: Field okra', exact: true }).click()
    await cataloguePage.getByRole('button', { name: 'Shopping list', exact: true }).click()
    assert.equal(await cataloguePage.locator('.market-total strong').textContent(), '৳18')
    await cataloguePage.getByRole('button', { name: 'Essentials', exact: true }).click()
    await cataloguePage.getByLabel('Choose a market').selectOption('unreported-market')
    await okra.getByText('Price unavailable', { exact: true }).waitFor()
    assert.equal(await okra.locator('.market-move').count(), 0, 'Never reuse the previous market’s change')
    cataloguePayload = { ...makeCatalogue(1800, 50), products: [], retailReports: [] }
    await cataloguePage.getByRole('button', { name: 'Refresh prices', exact: true }).click()
    await okra.waitFor({ state: 'hidden' })
    await cataloguePage.getByText('Display filters', { exact: true }).click()
    await cataloguePage.getByRole('button', { name: 'Watchlist only', exact: true }).click()
    const absent = cataloguePage.getByRole('region', { name: 'Saved products not in this catalogue' })
    await absent.getByRole('button', { name: 'Remove from watchlist: item-field-okra', exact: true }).click()
    await absent.waitFor({ state: 'hidden' })
    await catalogProfile.context.close()
    console.log('PASS: publisher catalogue, labelled image, timed up/down sync, new item in basket, and exact market isolation')

    await p.goto(origin + '/habits/')
    await p.getByLabel('Habit name').fill('Evening reading')
    await p.getByRole('button', { name:'Add habit', exact:true }).click()
    await p.getByRole('button', { name:'Check in today', exact:true }).click()
    await p.reload()
    await p.getByRole('button', { name:/Undo today.*check-in/ }).waitFor()
    const exportDialog = await fileDialog(p, 'Backup')
    const downloading = p.waitForEvent('download')
    await exportDialog.getByRole('button', { name:'Export portable data' }).click()
    const stream = await (await downloading).createReadStream()
    const chunks = []
    for await (const chunk of stream) chunks.push(chunk)
    const bytes = Buffer.concat(chunks)
    const saved = JSON.parse(bytes)
    assert.ok(saved.data.tasks.tasks.some(t => t.title === 'Evening reading' && t.completedDates.length === 1))
    assert.ok(saved.data.money.transactions.some(t => t.note === 'Browser expense'))
    const recipient = await open(390, base)
    const review = await fileDialog(recipient.page, 'Restore Data')
    const input = review.locator('input[type=file]')
    const before = await recipient.page.evaluate(() => localStorage.getItem('selfsync-money-v2'))
    await input.setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{"schema":"unknown"}')})
    await review.getByRole('alert').waitFor()
    assert.equal(await recipient.page.evaluate(() => localStorage.getItem('selfsync-money-v2')), before)
    await input.setInputFiles({name:'verified.json',mimeType:'application/json',buffer:bytes})
    await review.getByText('Included in this file', { exact:true }).waitFor()
    assert.equal(await recipient.page.evaluate(() => localStorage.getItem('selfsync-money-v2')), before)
    await review.getByRole('button', { name:'Merge with this device' }).click()
    await recipient.page.waitForFunction(() => JSON.parse(localStorage.getItem('selfsync-money-v2') || '{}').state?.wallets.find(w => w.id === 'default')?.balance === 29.5)
    await recipient.page.goto(origin + '/habits/')
    await recipient.page.getByRole('button', {name:/Undo today.*check-in/}).waitFor()
    await recipient.context.close()
    console.log('PASS: habit survives reload; downloaded file restores in fresh profile; invalid file and preview made no writes')
    const primaryRoutes = ['/tasks/', '/namaz/', '/home/', '/money/', '/settings/']
    const themedRoots = { '/tasks/': '.az-workroom', '/namaz/': '.sahn-root', '/home/': '.home-root[data-dayline]', '/money/': '.mon-studio', '/settings/': '.st-root', '/mail/': '.postroom', '/market/': '.market-scene' }
    for (const route of [...primaryRoutes, '/analytics/', '/habits/', '/mail/', '/market/']) {
      await p.goto(origin + route, { waitUntil: 'domcontentloaded' })
      const nav = p.getByRole('navigation', { name: 'Main navigation', exact: true })
      await nav.waitFor()
      await p.waitForFunction(() => document.querySelector('main.shell-content')?.innerText.trim().length > 12)
      assert.deepEqual(await nav.getByRole('link').evaluateAll(els => els.map(el => el.getAttribute('href'))), primaryRoutes, route)
      assert.deepEqual(await nav.locator('[aria-current="page"]').evaluateAll(els => els.map(el => el.getAttribute('href'))), primaryRoutes.includes(route) ? [route] : [], route)
      assert.deepEqual(await dockMaterial(p), todayDock, `Dock material diverged from Today on ${route}`)
      if (themedRoots[route]) {
        const palette = await p.locator(themedRoots[route]).evaluate(screen => {
          const shell = screen.closest('.app-shell')
          const scroller = screen.closest('.shell-content')
          const header = shell.querySelector('.shell-bar')
          const headerTop = header.getBoundingClientRect().top
          scroller.scrollTop = scroller.scrollHeight
          const { backgroundColor, backgroundImage, backgroundAttachment } = getComputedStyle(scroller)
          return {
            screen: getComputedStyle(screen).backgroundColor,
            gradient: backgroundImage,
            attachment: backgroundAttachment,
            padding: backgroundColor,
            backing: getComputedStyle(shell).backgroundColor,
            atEnd: scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2,
            headerStill: header.getBoundingClientRect().top === headerTop,
          }
        })
        assert.ok(palette.atEnd && palette.headerStill && palette.padding === palette.backing, `Shell canvas or floating header did not hold through scrolling on ${route}: ${JSON.stringify(palette)}`)
        if (route === '/mail/') assert.equal(palette.screen, palette.padding, 'Mail canvas should extend behind the header')
        else assert.ok(palette.screen === 'rgba(0, 0, 0, 0)' && palette.gradient.startsWith('radial-gradient(') && palette.attachment === 'local', `Tab gradient should fill the scrollport behind the header on ${route}: ${JSON.stringify(palette)}`)
      }
      if (route === '/mail/') {
        const connect = p.getByRole('button', { name: 'Connect Gmail', exact: true })
        await connect.waitFor()
        assert.equal(await connect.isEnabled(), expectWebGmail, 'Exported Gmail availability must match the current Web client configuration')
      }
    }
    await phone.context.close()

    const tablet = await open(1024, {})
    await tablet.page.goto(origin + '/home/')
    await tablet.page.getByRole('link', { name: 'কাজ যোগ', exact: true }).waitFor()
    await assertHeaderReflow(tablet.page, '.today-tabs')
    const targets = await tablet.page.locator('nav.shell-nav a').evaluateAll(els => els.map(el => el.getBoundingClientRect()).map(r => [r.width, r.height]))
    assert.ok(targets.length === 5 && targets.every(([w,h]) => w >= 44 && h >= 44), 'Tablet primary navigation target size')
    const desktopTools = tablet.page.locator('.today-tabs')
    const palettes = []
    for (const [tool, label] of [['notes', 'নোট'], ['health', 'স্বাস্থ্য'], ['zakat', 'যাকাত']]) {
      await desktopTools.getByRole('link', { name: label, exact: true }).click()
      const material = await personalSurface(tablet.page, tool, label)
      assert.ok(material.fits && material.heroClear && material.motion === 'none', `${label} should fit desktop, clear the tabs, and respect reduced motion`)
      palettes.push(material.canvas)
    }
    assert.equal(new Set(palettes).size, 3, 'Each tool should have its own dark canvas')
    await desktopTools.getByRole('link', { name: 'আজ', exact: true }).click()
    await tablet.page.getByRole('link', { name: 'বাজার খুলুন', exact: true }).click()
    await tablet.page.getByRole('heading', { name: 'আজকের বাজার', level: 1 }).waitFor()
    assert.ok(await tablet.page.locator('.market-page').evaluate(el => el.scrollWidth <= el.clientWidth), 'Bengali market page should not overflow its container')
    await tablet.context.close()
    console.log('PASS: shared dock material, matched page canvases at end of scroll, and accessible tablet navigation')

    const personal = await open(390, { 'selfsync-settings': JSON.stringify({ version: 1, state: { language: 'en', theme: 'light' } }) })
    const toolsPage = personal.page
    await toolsPage.goto(origin + '/home/')
    const toolTabs = toolsPage.locator('.today-tabs')
    const selectTool = name => toolTabs.getByRole('link', { name, exact: true }).click()
    const todayMaterial = () => toolsPage.locator('[data-dayline] .rhythm-hero').evaluate(el => {
      const { backgroundImage, backgroundColor, borderRadius } = getComputedStyle(el)
      return { backgroundImage, backgroundColor, borderRadius }
    })
    const originalToday = await todayMaterial()
    await selectTool('Notes')
    const mobileNotes = await personalSurface(toolsPage, 'notes', 'Notes')
    assert.ok(mobileNotes.fits && mobileNotes.heroClear, 'Notes should fit mobile without hiding the title behind tabs')
    await assertTransparentHeader(toolsPage)

    const textNote = toolsPage.getByRole('button', { name: 'Text', exact: true })
    await textNote.click()
    const editor = toolsPage.getByRole('dialog', { name: 'New note', exact: true })
    const noteTitle = editor.getByLabel('Title', { exact: true })
    await noteTitle.fill('Glass notebook sample')
    await editor.locator('textarea').fill('A durable note for browser verification.')
    await editor.getByRole('button', { name: 'Preview', exact: true }).click()
    assert.equal(await editor.getByRole('button', { name: 'Bold', exact: true }).isVisible(), false)
    await editor.getByRole('button', { name: 'Edit', exact: true }).click()
    await toolsPage.keyboard.press('Escape')
    await editor.getByRole('heading', { name: 'Discard unsaved changes?' }).waitFor()
    assert.ok(await editor.evaluate(el => el instanceof HTMLDialogElement && el.matches(':modal')))
    await editor.getByRole('button', { name: 'Keep editing' }).click()
    assert.equal(await noteTitle.inputValue(), 'Glass notebook sample')
    await toolsPage.setViewportSize({ width: 320, height: 325 })
    await editor.locator('.notes-editor-body').evaluate(el => { el.scrollTop = el.scrollHeight })
    const createNote = editor.getByRole('button', { name: 'Create', exact: true })
    await toolsPage.waitForFunction(() => {
      const create = document.querySelector('.notes-editor-footer .tool-primary')
      const rect = create?.getBoundingClientRect()
      return rect && rect.top >= 0 && rect.bottom <= innerHeight && document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest('button') === create
    })
    await createNote.click()
    await editor.waitFor({ state: 'hidden' })
    await toolsPage.setViewportSize({ width: 390, height: 844 })
    await toolsPage.waitForFunction(() => document.activeElement?.textContent.trim() === 'Text')
    const noteSearch = toolsPage.getByRole('searchbox', { name: 'Search notes' })
    await noteSearch.fill('not in the collection')
    await toolsPage.getByRole('heading', { name: 'No matching notes' }).waitFor()
    await toolsPage.getByRole('button', { name: 'Clear search' }).click()
    await toolsPage.getByRole('button', { name: 'Grid view' }).click()
    const note = toolsPage.getByRole('button', { name: 'Glass notebook sample', exact: true })
    await note.click()
    const reader = toolsPage.getByRole('dialog', { name: 'Read note', exact: true })
    await reader.getByText('A durable note for browser verification.').waitFor()
    await reader.getByRole('button', { name: 'Move to Trash', exact: true }).click()
    await reader.waitFor({ state: 'hidden' })
    await toolsPage.getByRole('button', { name: 'Undo', exact: true }).click()
    await note.waitFor()

    await toolsPage.getByRole('button', { name: 'Image', exact: true }).click()
    await editor.getByLabel('Title', { exact: true }).fill('Attached image')
    const createImage = editor.getByRole('button', { name: 'Create', exact: true })
    assert.equal(await createImage.isEnabled(), false, 'Image note needs an attachment')
    await toolsPage.evaluate(() => {
      const decode = HTMLImageElement.prototype.decode
      HTMLImageElement.prototype.decode = function () { return new Promise((resolve, reject) => {
        window.finishNoteImage = () => { HTMLImageElement.prototype.decode = decode; decode.call(this).then(resolve, reject) }
      }) }
    })
    const { PNG } = require('pngjs')
    const pixel = new PNG({ width: 1, height: 1 })
    pixel.data.fill(255)
    await editor.getByLabel('Image file').setInputFiles({ name: 'lens.png', mimeType: 'image/png', buffer: PNG.sync.write(pixel) })
    await editor.getByText('Preparing image...', { exact: true }).waitFor()
    await toolsPage.waitForFunction(() => typeof window.finishNoteImage === 'function')
    assert.equal(await createImage.isEnabled(), false, 'Image decode must finish before save')
    await toolsPage.evaluate(() => { window.finishNoteImage() })
    await createImage.click()
    await toolsPage.getByRole('button', { name: 'Attached image', exact: true }).waitFor()

    await toolsPage.emulateMedia({ contrast: 'more' })
    await toolsPage.waitForFunction(() => getComputedStyle(document.querySelector('.tool-hero')).backdropFilter === 'none')
    assert.equal((await personalSurface(toolsPage, 'notes', 'Notes')).blur, 'none', 'Higher contrast should use the solid surface')
    await toolsPage.emulateMedia({ contrast: 'no-preference' })

    await selectTool('Health')
    assert.ok((await personalSurface(toolsPage, 'health', 'Health')).fits, 'Health should fit mobile')
    const weight = toolsPage.locator('.bmi-measure input[name="weight"]')
    const height = toolsPage.locator('.bmi-measure input[name="height"]')
    assert.equal(await weight.inputValue(), '')
    assert.equal(await height.inputValue(), '')
    const saveBMI = toolsPage.getByRole('button', { name: 'Save to history', exact: true })
    assert.equal(await saveBMI.isEnabled(), false, 'Opening Health must not make example measurements saveable')
    await weight.fill('64')
    await height.fill('50')
    await toolsPage.getByRole('button', { name: 'Inches', exact: true }).click()
    const endpoint = await height.inputValue()
    await height.fill('')
    await height.fill(endpoint)
    assert.equal(await height.getAttribute('aria-invalid'), null, 'A displayed converted endpoint must remain valid')
    await toolsPage.getByRole('button', { name: 'Centimeters', exact: true }).click()
    await height.fill('160')
    assert.equal((await toolsPage.locator('.bmi-category-badge').innerText()).trim(), 'Overweight')
    await weight.fill('99.96')
    await height.fill('200')
    assert.equal(await toolsPage.locator('.bmi-score').innerText(), '24.99')
    await saveBMI.click()
    await toolsPage.getByText('BMI saved on this device.', { exact: true }).waitFor()
    await toolsPage.reload()
    assert.equal(await weight.inputValue(), '', 'Saved records must not silently fill a new calculation')
    await toolsPage.getByRole('button', { name: 'Use last measurements', exact: true }).click()
    assert.equal(await height.inputValue(), '200')
    await toolsPage.evaluate(() => {
      const [saved] = JSON.parse(localStorage.getItem('az-health'))
      const older = Array.from({ length: 6 }, (_, i) => ({ ...saved, id: `older-bmi-${i}`, date: saved.date - (i + 1) * 86400000 }))
      localStorage.setItem('az-health', JSON.stringify([...older, saved]))
      window.dispatchEvent(new Event('selfsync:data-refreshed'))
    })
    const bmiHistory = toolsPage.getByRole('region', { name: 'BMI history', exact: true })
    await bmiHistory.getByRole('button', { name: 'Load older records', exact: true }).click()
    assert.equal(await bmiHistory.locator('.bmi-record').count(), 7)
    await bmiHistory.getByRole('button', { name: 'Clear history', exact: true }).click()
    await bmiHistory.getByRole('button', { name: 'Cancel', exact: true }).click()
    assert.equal(await bmiHistory.locator('.bmi-record').count(), 7)

    await toolsPage.setViewportSize({ width: 320, height: 760 })
    await selectTool('Zakat')
    assert.ok((await personalSurface(toolsPage, 'zakat', 'Zakat')).fits, 'Zakat should fit a narrow screen')
    await toolsPage.getByRole('button', { name: /Gold Nisab/ }).click()
    const nextZakat = toolsPage.getByRole('button', { name: 'Next', exact: true })
    await nextZakat.click()
    await toolsPage.getByRole('button', { name: /My Own Prices/ }).click()
    const goldPrice = toolsPage.getByLabel('Pure gold price (BDT per gram, 24K)', { exact: true })
    await goldPrice.fill('.')
    await toolsPage.getByRole('button', { name: 'Back', exact: true }).click()
    await nextZakat.click()
    assert.equal(await goldPrice.inputValue(), '.', 'Going back must retain the invalid draft for correction')
    await nextZakat.click()
    assert.equal(await goldPrice.getAttribute('aria-invalid'), 'true')
    assert.ok(await goldPrice.evaluate(el => document.activeElement === el), 'Next should focus the invalid field')
    await toolsPage.evaluate(() => {
      const setItem = Storage.prototype.setItem
      window.restoreZakatStorage = () => { Storage.prototype.setItem = setItem }
      Storage.prototype.setItem = function (key, value) { if (key === 'az-zakat-prefs') throw new Error('Quota exceeded'); setItem.call(this, key, value) }
    })
    await goldPrice.fill('1000')
    await nextZakat.click()
    assert.equal(await goldPrice.getAttribute('aria-invalid'), 'true', 'An unsaved price must not reach the estimate')
    await toolsPage.evaluate(() => { window.restoreZakatStorage() })
    await goldPrice.fill('1001')
    await nextZakat.click()
    await toolsPage.getByLabel('Cash in Hand', { exact: true }).fill('100000')
    for (let step = 0; step < 4; step++) await nextZakat.click()
    await toolsPage.getByRole('button', { name: 'View estimate', exact: true }).click()
    const estimate = toolsPage.locator('.zk-estimate-amount')
    assert.equal(await estimate.innerText(), '৳2,500')
    await toolsPage.evaluate(() => {
      const draft = JSON.parse(localStorage.getItem('az-zakat-prefs'))
      localStorage.setItem('az-zakat-prefs', JSON.stringify({ ...draft, cashInHand: 200000 }))
      window.dispatchEvent(new Event('selfsync:data-refreshed'))
    })
    await toolsPage.getByText('Rates or the draft have changed since this estimate.', { exact: false }).waitFor()
    assert.equal(await estimate.innerText(), '৳2,500', 'The reviewed estimate must not update silently')
    await toolsPage.getByRole('button', { name: 'Top', exact: true }).click()
    assert.equal(await toolsPage.locator('.shell-content').evaluate(el => el.scrollTop), 0)
    await toolsPage.getByRole('button', { name: 'Review prices', exact: true }).click()
    await goldPrice.waitFor()

    await selectTool('Today')
    assert.deepEqual(await todayMaterial(), originalToday, 'Visiting the tools should not retheme Today')
    assert.deepEqual([...personal.external], [], 'Local Notes and manual Zakat should not contact providers')
    await personal.context.close()
    console.log('PASS: personal tool surfaces, Notes dialogs and images, BMI input and history, and validated Zakat estimate review')

    const layoutPhone = await open(320, base)
    for (const [route, lead] of [
      ['/home/?panel=notes', '[data-tool="notes"] .today-tabs'], ['/home/?panel=health', '[data-tool="health"] .today-tabs'],
      ['/home/?panel=zakat', '[data-tool="zakat"] .today-tabs'], ['/tasks/', '.az-workroom-headline'], ['/namaz/', '.sahn-nav'],
      ['/money/', '.mon-studio-tabs'], ['/settings/', '.st-control-center'], ['/mail/', '.post-masthead'], ['/market/', '.market-tabs'],
      ['/analytics/', 'section > h1'], ['/habits/', 'section > header'],
    ]) {
      await layoutPhone.page.goto(origin + route, { waitUntil: 'domcontentloaded' })
      await assertHeaderReflow(layoutPhone.page, lead)
    }
    await layoutPhone.page.locator('.shell-header-toggle').click()
    await layoutPhone.page.locator('.shell-nav').getByRole('link', { name: 'Money', exact: true }).click()
    await assertHeaderReflow(layoutPhone.page, '.mon-studio-tabs', false)
    await layoutPhone.page.setViewportSize({ width: 319, height: 460 })
    await layoutPhone.page.goto(origin + '/home/')
    await assertHeaderReflow(layoutPhone.page, '.today-tabs')
    await layoutPhone.context.close()
    console.log('PASS: each feature topbar clears the masthead when open and uses the compact space when folded')

    const nativeHeader = await open(320, base, true)
    const nativePage = nativeHeader.page
    await nativePage.goto(origin + '/settings/')
    const headerToggle = nativePage.locator('.shell-header-toggle')
    await headerToggle.waitFor()
    const nativeMasthead = nativePage.locator('#selfsync-masthead')
    assert.equal(await headerToggle.getAttribute('aria-expanded'), 'true')
    await assertHeaderReflow(nativePage, '.st-control-center')
    await nativeMasthead.getByRole('button', { name: 'Notifications', exact: true }).waitFor()
    assert.equal(await headerToggle.getAttribute('aria-expanded'), 'true')
    await headerToggle.click()
    await nativeMasthead.waitFor({ state: 'hidden' })
    await nativePage.evaluate(() => window.dispatchEvent(new Event('selfsync-open-notifications')))
    const nativeAlerts = nativePage.getByRole('dialog', { name: 'Notification center', exact: true })
    await nativeAlerts.waitFor()
    await nativeAlerts.getByRole('button', { name: 'Close notifications', exact: true }).click()
    await nativeAlerts.waitFor({ state: 'hidden' })
    assert.equal(await nativeMasthead.isVisible(), false)
    const settingsSearch = nativePage.locator('.st-root').getByRole('searchbox')
    await settingsSearch.fill('backup')
    await settingsSearch.press('ArrowDown')
    await nativePage.keyboard.press('Enter')
    await nativePage.waitForFunction(() => Boolean(document.activeElement?.closest('[id^="st-section-"]')))
    assert.deepEqual([...nativeHeader.external], [])
    await nativeHeader.context.close()
    console.log('PASS: Android header shows search and alerts by default, folds on request and preserves notifications; Settings search opens a section by keyboard')

    const locked = await open(390, { 'selfsync-settings': JSON.stringify({ version: 0, state: { language: 'en', pinEnabled: true, pinHash: '1509442', autoLockEnabled: true, autoLockMinutes: 1 } }) })
    await locked.page.clock.install()
    await locked.page.goto(origin + '/home/?panel=notes')
    await locked.page.getByRole('heading', { name: 'App locked' }).waitFor()
    assert.equal(await locked.page.locator('.app-shell').count(), 0)
    await locked.page.getByLabel('App PIN', { exact: true }).fill('9999')
    await locked.page.getByRole('button', { name: 'Unlock', exact: true }).click()
    await locked.page.getByText('Incorrect PIN', { exact: true }).waitFor()
    await locked.page.getByLabel('App PIN', { exact: true }).fill('1234')
    await locked.page.getByRole('button', { name: 'Unlock', exact: true }).click()
    await locked.page.locator('nav.shell-nav').waitFor()
    assert.match(await locked.page.evaluate(() => JSON.parse(localStorage.getItem('selfsync-settings')).state.pinHash), /^pbkdf2-sha256\$/)
    await locked.page.clock.fastForward(61000)
    await locked.page.getByRole('heading', { name: 'App locked' }).waitFor()
    assert.equal(await locked.page.locator('.app-shell').count(), 0)
    await locked.page.goto(origin + '/market/')
    await locked.page.getByRole('heading', { name: 'App locked' }).waitFor()
    assert.equal(await locked.page.locator('.market-page').count(), 0)
    await locked.context.close()
    const broken = await open(390, { 'selfsync-settings': 'unreadable fixture' })
    await broken.page.goto(origin + '/money/')
    await broken.page.getByRole('alert').filter({ hasText: 'লক সেটিংস পড়া যায়নি' }).waitFor()
    assert.equal(await broken.page.locator('.app-shell').count(), 0)
    assert.equal(await broken.page.evaluate(() => localStorage.getItem('selfsync-settings')), 'unreadable fixture')
    await broken.context.close()
    console.log('PASS: locked deep link, wrong PIN, legacy upgrade, idle relock, corrupt storage preserved')

    const workDay = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Dhaka' })
    const workStamp = `${workDay}T03:00:00Z`
    const workTasks = ['Hidden selection fixture', 'Visible selection fixture', 'Archived export fixture'].map((title, index) => ({
      id: `workroom-${index}`, title, status: index === 2 ? 'archived' : 'inbox', dueDate: workDay,
      completed: false, priority: 'medium', category: 'work', createdAt: workStamp, updatedAt: workStamp, position: index,
      completedDates: [], reminders: [], sessions: [], tags: [], dependencies: [], subtasks: [], recurring: 'none',
      ...(index === 2 ? { archivedAt: workStamp, mailFollowUp: { lane: 'reply', source: { accountId: 'workroom-private-account', messageId: 'workroom-private-message', threadId: 'workroom-private-thread' } } } : {}),
    }))
    const workroom = await open(320, { ...base, 'selfsync-tasks': JSON.stringify({ version: 0, state: { tasks: workTasks, viewMode: 'list', sortMode: 'manual' } }) })
    const w = workroom.page
    await w.goto(origin + '/tasks/')
    await w.getByRole('heading', { name: 'Tasks', exact: true }).waitFor()
    const createButton = w.getByRole('button', { name: 'New task', exact: true })
    await createButton.click()
    const quick = w.getByRole('dialog', { name: 'Create new task' })
    const quickTitle = quick.getByLabel('Task title', { exact: true })
    await quickTitle.fill('Unsaved sample today')
    assert.equal(await quickTitle.evaluate(el => el === document.activeElement), true)
    await w.keyboard.press('Escape')
    const discard = w.getByRole('alertdialog', { name: 'Discard the task draft?' })
    await discard.waitFor()
    assert.equal(await discard.locator('[data-task-cancel]').evaluate(el => el === document.activeElement), true)
    await discard.getByRole('button', { name: 'Keep editing', exact: true }).click()
    assert.equal(await quickTitle.inputValue(), 'Unsaved sample today')
    await quick.getByRole('button', { name: 'More options', exact: true }).click()
    await w.setViewportSize({ width: 320, height: 420 })
    await w.waitForFunction(() => {
      const dialog = document.querySelector('.az-dialog[open]')
      return dialog && dialog.getBoundingClientRect().bottom <= innerHeight
        && [...dialog.querySelectorAll('.az-dialog-footer button')].every(button => button.getBoundingClientRect().bottom <= innerHeight)
    })
    await w.keyboard.press('Escape')
    await discard.getByRole('button', { name: 'Discard draft', exact: true }).click()
    await quick.waitFor({ state: 'hidden' })
    await w.waitForFunction(() => document.activeElement?.textContent.trim() === 'New task')
    await w.setViewportSize({ width: 320, height: 720 })

    await w.getByRole('button', { name: 'View options', exact: true }).click()
    await w.getByRole('button', { name: 'Select tasks', exact: true }).click()
    await w.getByRole('checkbox', { name: 'Select Hidden selection fixture', exact: true }).check()
    await w.getByRole('searchbox', { name: 'Search tasks', exact: true }).fill('Visible selection')
    await w.getByText('0 selected in these results', { exact: true }).waitFor()
    await w.getByRole('checkbox', { name: 'Select Visible selection fixture', exact: true }).check()
    await w.getByRole('button', { name: 'Delete', exact: true }).click()
    const removal = w.getByRole('alertdialog', { name: 'Delete 1 task?' })
    await removal.getByText('Visible selection fixture', { exact: true }).waitFor()
    assert.equal(await removal.getByText('Hidden selection fixture', { exact: true }).count(), 0)
    assert.equal(await removal.locator('[data-task-cancel]').evaluate(el => el === document.activeElement), true)
    await removal.getByRole('button', { name: 'Delete 1 task', exact: true }).click()
    assert.deepEqual((await w.evaluate(() => JSON.parse(localStorage.getItem('selfsync-tasks')).state.tasks.map(task => task.id))).sort(), ['workroom-0', 'workroom-2'])
    await w.getByRole('button', { name: 'Clear task search', exact: true }).click()
    await w.getByRole('combobox', { name: 'Filter tasks', exact: true }).selectOption('archived')
    const [archivedDownload] = await Promise.all([w.waitForEvent('download'), w.getByRole('button', { name: 'Export shown (1)', exact: true }).click()])
    const archive = JSON.parse(fs.readFileSync(await archivedDownload.path(), 'utf8'))
    assert.equal(archive.tasks[0].title, 'Archived export fixture')
    assert.doesNotMatch(JSON.stringify(archive), /workroom-private-/)
    assert.deepEqual([...workroom.external], [])
    await workroom.context.close()
    console.log('PASS: Tasks native draft review, keyboard focus, short viewport, exact filtered deletion and redacted archive download')

    const swiper = await open(390, { ...base, 'selfsync-tasks': JSON.stringify({ version: 0, state: { viewMode: 'list', sortMode: 'manual', tasks: ['Swipe done', 'Swipe later'].map((title, i) => ({
      id: `swipe-${i}`, title, status: 'in-progress', priority: 'medium', category: 'personal', completed: false, recurring: 'none', tags: [], subtasks: [], reminders: [], dependencies: [],
      sessions: [], completedDates: [], position: i, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' })) } }) })
    const sw = swiper.page
    await sw.goto(origin + '/tasks/')
    const stored = () => sw.evaluate(() => JSON.parse(localStorage.getItem('selfsync-tasks')).state.tasks)
    const drag = async (title, dx, dy = 0) => {
      const row = sw.locator('.az-swipe').filter({ hasText: title })
      await row.scrollIntoViewIfNeeded()
      const box = await row.boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2
      const cdp = await swiper.context.newCDPSession(sw)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * i / 8, y: y + dy * i / 8 }] })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await cdp.detach()
    }
    await drag('Swipe done', 50)
    await drag('Swipe done', 20, 90)
    assert.ok((await stored()).every(task => !task.completed), 'A short or vertical drag must not change a task')
    assert.equal(await sw.locator('dialog[open]').count(), 0)
    await drag('Swipe done', 125)
    await sw.locator('.az-undo-bar').getByText('Task completed.', { exact: true }).waitFor()
    assert.equal((await stored()).find(task => task.id === 'swipe-0').completed, true)
    assert.ok(await sw.evaluate(() => {
      const bar = document.querySelector('.az-undo-bar').getBoundingClientRect(), dock = document.querySelector('.shell-dock').getBoundingClientRect()
      return bar.left >= 0 && bar.right <= innerWidth && bar.top > innerHeight / 2 && bar.bottom <= dock.top
    }), 'Undo must be fully visible above the navigation')
    await sw.getByRole('button', { name: 'Undo', exact: true }).click()
    await sw.locator('.az-undo-bar').waitFor({ state: 'hidden' })
    assert.equal((await stored()).find(task => task.id === 'swipe-0').completed, false)
    await sw.locator('.az-swipe').filter({ hasText: 'Swipe done' }).getByRole('checkbox').click()
    await sw.locator('.az-undo-bar').getByRole('button', { name: 'Undo', exact: true }).click()
    assert.equal((await stored()).find(task => task.id === 'swipe-0').completed, false, 'Checkbox completion offers the same Undo')
    await drag('Swipe later', -125)
    await sw.locator('.az-undo-bar').getByText('Moved to tomorrow.', { exact: true }).waitFor()
    assert.equal((await stored()).find(task => task.id === 'swipe-1').status, 'upcoming')
    await swiper.context.close()
    const newcomer = await open(320, base)
    await newcomer.page.goto(origin + '/tasks/')
    await newcomer.page.getByText('Add your first task', { exact: true }).waitFor()
    assert.equal(await newcomer.page.getByRole('searchbox', { name: 'Search tasks' }).count(), 0)
    await newcomer.page.goto(origin + '/home/')
    assert.notEqual(await newcomer.page.locator('.setup-card').evaluate(el => getComputedStyle(el).borderTopWidth), '0px', 'Setup card styles must load with Today')
    await newcomer.page.getByRole('button', { name: 'Hide setup card', exact: true }).click()
    await newcomer.page.reload()
    await newcomer.page.locator('.rhythm-hero').waitFor()
    assert.equal(await newcomer.page.locator('.setup-card').count(), 0)
    await newcomer.context.close()
    console.log('PASS: task swipe thresholds and Undo, first-task screen, and dismissible setup')

    const rounds = Number(process.env.SELFSYNC_BENCH_RUNS || 0)
    if (rounds > 0 && rounds <= 100) {
      const today = new Date().toLocaleDateString('sv-SE', {timeZone: 'Asia/Dhaka'})
      const stamp = today + 'T03:00:00Z'
      const data = { ...base,
        'selfsync-tasks': JSON.stringify({version:0,state:{tasks:Array.from({length:500},(_,i)=>({id:`t${i}`,title:`Task ${i}`,status:'inbox',completed:false,completedDates:[],priority:'medium',dueDate:today,createdAt:stamp,updatedAt:stamp,reminders:[],sessions:[],tags:[],dependencies:[],subtasks:[],recurring:'none'}))}}),
        'selfsync-money-v2': JSON.stringify({version:0,state:{transactions:Array.from({length:2000},(_,i)=>({id:`x${i}`,walletId:'default',type:'expense',status:'completed',amount:1,date:today,createdAt:stamp,category:'food'}))}}),
      }
      const times = { coldToday: [], firstTasksTab: [], taskSheet: [], revisitTasks: [] }
      async function measureClick(page, button, ready) {
        await page.evaluate(() => document.addEventListener('click', () => sessionStorage.setItem('test-click-at', String(performance.timeOrigin + performance.now())), { capture: true, once: true }))
        await button.click()
        await ready.waitFor()
        return Math.round(await page.evaluate(() => performance.timeOrigin + performance.now() - Number(sessionStorage.getItem('test-click-at'))))
      }
      for (let i=0; i<rounds; i++) {
        const run = await open(390, data)
        await run.page.goto(origin + '/', { waitUntil: 'domcontentloaded' })
        await run.page.getByRole('link', { name: 'Add task', exact: true }).waitFor()
        await run.page.locator('.today-sections').waitFor()
        await run.page.getByRole('button', { name:/^Start focus: Task \d+$/ }).first().waitFor()
        times.coldToday.push(Math.round(await run.page.evaluate(() => performance.now())))
        const add = run.page.getByRole('button', { name: 'New task', exact: true })
        times.firstTasksTab.push(await measureClick(run.page, run.page.locator('nav.shell-nav').getByRole('link', { name: 'Tasks', exact: true }), run.page.locator('.az-root article').first()))
        times.taskSheet.push(await measureClick(run.page, add, run.page.getByLabel('Task title', { exact: true })))
        await run.page.getByRole('dialog', { name:'Create new task' }).getByRole('button', { name:'Cancel', exact:true }).click()
        const nav = run.page.locator('nav.shell-nav')
        await nav.getByRole('link', { name:'Today', exact:true }).click()
        await run.page.getByRole('link', { name:'Log expense', exact:true }).waitFor()
        times.revisitTasks.push(await measureClick(run.page, nav.getByRole('link', {name:'Tasks',exact:true}), run.page.locator('.az-root article').first()))
        await run.context.close()
      }
      console.log(`Desktop Chromium / 390px / reduced motion / 500 tasks + 2,000 transactions / ${rounds} fresh contexts. Test-driver observation times, not Android startup or Flutter parity.`)
      for (const [label,samples] of Object.entries(times)) {
        samples.sort((a,b)=>a-b)
        console.log(`${label}: median=${samples[Math.floor((rounds-1)/2)]}ms p95=${samples[Math.ceil(rounds*.95)-1]}ms`)
      }
    }
    const planDay = '2026-12-03'
    const planWallets = [
      { id: 'default', name: 'Cash', currency: 'BDT', balance: 5000, type: 'cash', color: '#806441', icon: 'C', isDefault: true },
      { id: 'dollars', name: 'Travel wallet', currency: 'USD', balance: 80, type: 'cash', color: '#356851', icon: 'D', isDefault: false },
    ]
    const plans = Array.from({ length: 9 }, (_, index) => ({ id: `bill-${index}`, name: `Household bill ${index + 1}`, amount: 100, billingCycle: 'monthly', nextBillingDate: planDay, category: 'bills', status: 'active', walletId: 'default' }))
    plans.push({ ...plans[0], id: 'dollar-bill', name: 'Travel service', amount: 10, walletId: 'dollars' })
    plans.push({ ...plans[0], id: 'unassigned-bill', name: 'Old plan, unassigned', amount: 999, walletId: undefined })
    const money = await open(320, { ...base, 'selfsync-money-v2': JSON.stringify({ version: 0, state: {
      wallets: planWallets, subscriptions: plans, transactions: [], recurringTemplates: [{ id: 'income-plan', type: 'income', amount: 20, note: 'Recorded only on confirmation', category: 'salary', interval: 'monthly', nextDate: planDay, status: 'active', walletId: 'dollars' }],
    } }) })
    const m = money.page
    await m.clock.install({ time: new Date('2026-12-03T06:00:00Z') })
    await m.goto(`${origin}/money/`)
    await m.getByRole('heading', { name: 'Money', exact: true }).waitFor()
    const schedule = m.locator('section').filter({ has: m.getByRole('heading', { name: 'Upcoming schedule', exact: true }) })
    await schedule.getByText('900.00 BDT', { exact: true }).waitFor()
    await schedule.getByText('10.00 USD', { exact: true }).waitFor()
    await schedule.getByText(/excluded from totals/).waitFor()
    const readMoney = () => m.evaluate(() => JSON.parse(localStorage.getItem('selfsync-money-v2')).state)
    const planBefore = await readMoney()
    assert.equal(planBefore.transactions.length, 0, 'Opening Money must not silently post a due plan')
    assert.equal(planBefore.wallets.find(w => w.id === 'default').balance, 5000)
    await m.getByRole('button', { name: 'Log expense', exact: true }).click()
    const entry = m.getByRole('dialog', { name: 'Add Transaction', exact: true })
    const value = entry.getByLabel('Amount', { exact: false })
    await value.fill('১০.৫০')
    await m.setViewportSize({ width: 320, height: 420 })
    await m.waitForFunction(() => { const footer = document.querySelector('dialog[open] .mon-dialog-footer'); return footer && footer.getBoundingClientRect().bottom <= innerHeight + 1 })
    await entry.locator('[data-entry-wallet]').selectOption('dollars')
    await entry.getByRole('button', { name: 'Use amount in USD', exact: true }).waitFor()
    assert.equal(await value.inputValue(), '১০.৫০')
    await m.keyboard.press('Escape')
    await entry.getByText('Discard unsaved changes?', { exact: true }).waitFor()
    await entry.getByRole('button', { name: 'Discard changes', exact: true }).click()
    await entry.waitFor({ state: 'hidden' })
    await m.setViewportSize({ width: 320, height: 844 })
    await m.getByRole('button', { name: 'Bills', exact: true }).click()
    await m.getByRole('heading', { name: 'Bills and subscriptions', exact: true }).waitFor()
    await m.getByText('Household bill 9', { exact: true }).waitFor()
    const firstBill = m.locator('li').filter({ has: m.getByText('Household bill 1', { exact: true }) })
    await firstBill.getByRole('button', { name: 'Log as paid', exact: true }).click()
    const pay = m.locator('dialog[open]').filter({ hasText: 'Household bill 1' })
    await pay.locator('dd').filter({ hasText: /^Household bill 1$/ }).waitFor()
    assert.equal((await readMoney()).transactions.length, 0, 'Review does not make a posting')
    await pay.getByRole('button', { name: 'Confirm record', exact: true }).click()
    const postedMoney = await readMoney()
    assert.equal(postedMoney.transactions.length, 1)
    assert.equal(postedMoney.wallets.find(w => w.id === 'default').balance, 4900)
    assert.equal(postedMoney.wallets.find(w => w.id === 'dollars').balance, 80)
    assert.equal(postedMoney.subscriptions.find(s => s.id === 'bill-0').nextBillingDate, '2027-01-03')
    await m.reload()
    await m.getByRole('heading', { name: 'Money', exact: true }).waitFor()
    assert.equal((await readMoney()).transactions.length, 1, 'Reload must preserve exactly one posting')
    assert.deepEqual([...money.external], [])
    await money.context.close()
    console.log('PASS: Money sums all nine bills, keeps currencies separate, preserves drafts, and records the reviewed bill once')

    // A new user, on the narrowest phone: every Money section used once, checking the ledger after each step.
    const fresh = await open(320, { ...base, 'selfsync-money-v2': JSON.stringify({ version: 0, state: {
      wallets: [{ ...planWallets[0], balance: 0 }], transactions: [],
      budgets: [{ month: '2026-11', salary: 0, budgets: { food: 1000 } }], categoryLimits: [{ category: 'rent', monthlyLimit: 900, spent: 0, alertAtPercent: 80, enabled: true }],
    } }) })
    const n = fresh.page
    await n.clock.install({ time: new Date('2026-12-03T06:00:00Z') })
    await n.goto(`${origin}/money/`)
    await n.getByRole('heading', { name: 'Money', exact: true }).waitFor()
    const book = () => n.evaluate(() => JSON.parse(localStorage.getItem('selfsync-money-v2')).state)
    const cash = async () => (await book()).wallets[0].balance
    const dialog = n.locator('dialog[open]')
    const section = name => n.getByRole('group', { name: 'Money sections' }).getByRole('button', { name, exact: true }).click()
    const fits = async name => assert.ok(await n.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} must fit 320px`)

    await n.getByRole('button', { name: 'Log expense', exact: true }).click()
    await dialog.locator('[data-entry-amount]').fill('850')
    await dialog.getByLabel('Category').selectOption('food')
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await dialog.locator('[data-entry-counted]').fill('500')
    await dialog.getByRole('button', { name: 'Correct balance', exact: true }).click()
    await dialog.getByText(/at least BDT 850/).waitFor()
    assert.equal(await cash(), 0, 'A refused correction changes nothing')
    await dialog.locator('[data-entry-counted]').fill('150000')
    await dialog.getByRole('button', { name: 'Correct balance', exact: true }).click()
    await dialog.getByText(/BDT 1,50,000 → BDT 1,49,150/).waitFor()
    assert.equal(await dialog.locator('[data-entry-amount]').inputValue(), '850', 'The expense draft is kept')
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await dialog.waitFor({ state: 'detached' })
    assert.equal(await cash(), 149150)
    await n.getByText('BDT 850.00', { exact: false }).first().waitFor()

    await section('Budget')
    await n.getByRole('button', { name: 'Use the same limits', exact: true }).click()
    await n.getByText('Close to the limit', { exact: true }).waitFor()
    await n.getByRole('button', { name: 'Add them to this month', exact: true }).click()
    assert.deepEqual((await book()).budgets.find(b => b.month === '2026-12').budgets, { food: 1000, rent: 900 })
    await fits('Budget')

    await section('Loans')
    await n.getByRole('button', { name: 'Add loan', exact: true }).click()
    await dialog.getByLabel('Person').fill('Rahim')
    await dialog.getByLabel('Amount (BDT)').fill('২০০০')
    await dialog.getByLabel('Loan date').fill('2026-11-01')
    await dialog.getByLabel('Due date (optional)').fill('2026-12-01')
    await dialog.getByRole('button', { name: 'Save loan', exact: true }).click()
    await n.getByText('Overdue by 2 days', { exact: true }).waitFor()
    await n.getByRole('button', { name: 'Money returned', exact: true }).click()
    await dialog.getByLabel('Amount (BDT)').fill('500')
    await dialog.getByText('Outstanding after saving: BDT 1,500').waitFor()
    await dialog.getByRole('button', { name: 'Save entry', exact: true }).click()
    await n.getByRole('button', { name: 'Edit loan: Rahim', exact: true }).waitFor()
    await fits('Loans')
    await n.getByRole('button', { name: 'Returned in full', exact: true }).click()
    await dialog.getByRole('button', { name: 'Save entry', exact: true }).click()
    await n.getByText('Settled', { exact: true }).waitFor()
    assert.equal(await n.getByText(/Overdue/).count(), 0, 'A settled loan is not overdue')
    assert.equal(await cash(), 149150)

    await section('Goals')
    await n.getByRole('button', { name: 'Add goal', exact: true }).click()
    await dialog.locator('[data-goal-name]').fill('Trip')
    await dialog.getByLabel('Target amount (BDT)').fill('5000')
    await dialog.getByRole('button', { name: 'Save goal', exact: true }).click()
    for (const [button, amount, expected] of [['Add savings', '300', 148850], ['Take back', '300', 149150]]) {
      await n.getByRole('button', { name: button, exact: true }).click()
      await dialog.locator('[data-goal-value]').fill(amount)
      await dialog.getByRole('button', { name: 'Confirm', exact: true }).click()
      await dialog.waitFor({ state: 'detached' })
      assert.equal(await cash(), expected)
    }
    await n.getByRole('button', { name: 'Remove empty goal', exact: true }).waitFor()
    await fits('Goals')

    await section('Analytics')
    await n.getByText(/Nothing recorded|more went out than came in/).waitFor()
    await n.getByText('BDT 850 more went out than came in.', { exact: true }).waitFor()
    assert.equal(await n.locator('[data-report-period]').innerText(), 'December 2026')
    await n.getByRole('button', { name: 'Later period', exact: true }).waitFor()
    await fits('Analytics')

    await n.getByRole('button', { name: 'Wallet tools', exact: true }).click()
    await dialog.getByLabel('Actual balance now (BDT)').fill('100')
    await dialog.getByText(/BDT 1,49,050 will be removed as a correction/).waitFor()
    await dialog.getByRole('button', { name: 'Correct balance', exact: true }).click()
    await dialog.waitFor({ state: 'detached' })
    assert.equal(await cash(), 100)
    await n.getByText('BDT 850 more went out than came in.', { exact: true }).waitFor()
    assert.deepEqual([...fresh.external], [])
    await fresh.context.close()
    console.log('PASS: a new Money user can record the first expense, reuse limits, settle a loan, take savings back and read an exact report')

    const cachedAyahs = Array.from({ length: 7 }, (_, i) => ({ number: i + 1, numberInSurah: i + 1, arabic: 'Reader test text', bangla: 'Layout test translation.' }))
    const prayerRoom = await open(320, { ...base, 'namaz-quran-cache': JSON.stringify({ 1: { surah: 1, ayahs: cachedAyahs } }), 'namaz-settings': JSON.stringify({ version: 3, state: {
      location: { latitude: 40.71, longitude: -74, city: 'New York', source: 'manual', timezone: 'America/New_York' },
      calculationMethod: 2, madhab: 'shafi', autoDetectLocation: false,
    } }) })
    const r = prayerRoom.page
    await r.clock.install({ time: new Date('2026-12-04T02:40:00Z') })
    await r.goto(`${origin}/namaz/`)
    await r.getByRole('heading', { name: 'Namaz', exact: true }).waitFor()
    const horizon = r.locator('.sahn-horizon')
    await horizon.getByRole('heading', { name: 'Fajr', exact: true }).waitFor()
    await horizon.getByText('America/New_York', { exact: true }).waitFor()
    const prayerTime = horizon.locator('time')
    const nextInstant = new Date(await prayerTime.getAttribute('datetime'))
    assert.equal((await prayerTime.innerText()).replace(/\s+/g, ' '), new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hourCycle: 'h12' }).format(nextInstant).replace(/\s+/g, ' '))
    const prayerNav = r.getByRole('navigation', { name: 'Prayer sections', exact: true })
    for (const button of ['Times', 'Qibla', 'Quran', 'More']) {
      const rect = await prayerNav.getByRole('button', { name: button, exact: true }).boundingBox()
      assert.ok(rect && rect.width >= 48 && rect.height >= 48)
    }
    const morePrayerTools = prayerNav.getByRole('button', { name: 'More', exact: true })
    await morePrayerTools.click()
    const prayerMenu = r.getByRole('dialog', { name: 'More prayer tools', exact: true })
    await prayerMenu.getByRole('button', { name: 'Prayer settings', exact: true }).waitFor()
    await r.keyboard.press('Escape')
    await prayerMenu.waitFor({ state: 'hidden' })
    assert.equal(await morePrayerTools.evaluate(el => el === document.activeElement), true)
    await prayerNav.getByRole('button', { name: 'Qibla', exact: true }).click()
    await r.waitForFunction(() => /°/.test(document.querySelector('[aria-label="Qibla"]')?.textContent || ''))
    assert.equal(await r.getByText('Live', { exact: true }).count(), 0, 'Saved location alone must not imply live compass data')
    await prayerNav.getByRole('button', { name: 'Quran', exact: true }).click()
    await r.getByRole('button', { name: 'Read Al-Fatihah', exact: true }).click()
    await r.locator('.qz-reading-toolbar').waitFor()
    await r.locator('.shell-content').evaluate(el => { el.scrollTop = 425 })
    await r.locator('.qz-reading-toolbar .qz-progress-pill').waitFor()
    const readerLayout = () => r.locator('.qz-reading-toolbar').evaluate(el => {
      const prayer = document.querySelector('.sahn-nav').getBoundingClientRect()
      return { barTop: prayer.top, barBottom: prayer.bottom, readerTop: el.getBoundingClientRect().top }
    })
    const openReader = await readerLayout()
    assert.ok(openReader.readerTop > openReader.barBottom)
    await r.locator('.shell-header-toggle').click()
    await r.waitForFunction(top => document.querySelector('.sahn-nav').getBoundingClientRect().top < top - 10, openReader.barTop)
    const foldedReader = await readerLayout()
    assert.ok(foldedReader.readerTop < openReader.readerTop && foldedReader.readerTop > foldedReader.barBottom)
    assert.deepEqual([...prayerRoom.external], [], 'Prayer times, saved-location Qibla and a cached Quran chapter are local')
    await prayerRoom.context.close()
    console.log('PASS: Namaz saved-zone next prayer, More focus, local Qibla and clear stacked Quran controls')

    const androidTools = await open(320, {
      'selfsync-settings': JSON.stringify({ version: 1, state: { language: 'en', theme: 'light' } }),
      'namaz-settings': JSON.stringify({ version: 3, state: { autoDetectLocation: false, calculationMethod: 2, madhab: 'shafi',
        location: { latitude: 23.81, longitude: 90.41, city: 'Dhaka', source: 'manual', timezone: 'Asia/Dhaka' } } }),
      'namaz-quran-cache': JSON.stringify({ 1: { surah: 1, ayahs: cachedAyahs } }),
    }, true, 'America/Los_Angeles')
    const prayerTools = androidTools.page
    await androidTools.context.addInitScript(() => {
      window.Capacitor = {
        PluginHeaders: [{ name: 'App', methods: [{ name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'promise' }] }],
        nativeCallback(plugin, method, { eventName }, callback) {
          if (plugin === 'App' && method === 'addListener' && eventName === 'backButton') window.testPrayerBack = () => callback({ canGoBack: false })
          return `${plugin}-${eventName}`
        },
        nativePromise: async () => undefined,
      }
      window.testRecitation = { fail: true, urls: [] }
      window.Audio = class {
        constructor(src) { this.src = src; this.paused = true; window.testRecitation.urls.push(src) }
        async play() {
          if (window.testRecitation.fail) throw new Error('Fixture: playback denied')
          this.paused = false
        }
        pause() { this.paused = true; this.onpause?.() }
        removeAttribute(name) { if (name === 'src') this.src = '' }
        load() {}
      }
    })
    await prayerTools.clock.install({ time: new Date('2026-03-01T02:40:00Z') })
    await prayerTools.goto(origin + '/namaz/')
    await prayerTools.waitForFunction(() => typeof window.testPrayerBack === 'function')
    const toolNav = prayerTools.getByRole('navigation', { name: 'Prayer sections', exact: true })
    const more = toolNav.getByRole('button', { name: 'More', exact: true })
    const sheet = title => prayerTools.getByRole('dialog', { name: title, exact: true })
    const menu = sheet('More prayer tools')
    const pressAppBack = () => prayerTools.evaluate(() => { window.testPrayerBack() })
    const toolRoot = name => prayerTools.locator(`.sahn-root[data-prayer-tool="${name}"]`)
    async function assertPrayerSheet(dialog) {
      await dialog.waitFor()
      assert.ok(await dialog.evaluate(el => {
        const rect = el.getBoundingClientRect(), view = window.visualViewport
        const left = view?.offsetLeft ?? 0, top = view?.offsetTop ?? 0
        return el.matches(':modal') && el.scrollWidth <= el.clientWidth + 1 && rect.left >= left && rect.top >= top &&
          rect.right <= left + (view?.width ?? innerWidth) + 1 && rect.bottom <= top + (view?.height ?? innerHeight) + 1
      }), `The dialog should be fully inside the visible viewport: ${await dialog.getAttribute('aria-labelledby')}`)
    }
    async function moreTool(name, id) {
      await more.click()
      await assertPrayerSheet(menu)
      await menu.getByRole('button', { name, exact: true }).click()
      await toolRoot(id).locator('.prayer-tool-hero').waitFor()
      assert.ok(await toolRoot(id).evaluate(el => { const port = el.closest('.shell-content'); return port.scrollWidth <= port.clientWidth + 1 }), `${name} should fit a 320px viewport`)
    }
    await more.click()
    await assertPrayerSheet(menu)
    await prayerTools.emulateMedia({ contrast: 'more' })
    await prayerTools.waitForFunction(() => getComputedStyle(document.querySelector('.prayer-dialog[open]')).backdropFilter === 'none')
    await prayerTools.emulateMedia({ contrast: 'no-preference' })
    await pressAppBack()
    await menu.waitFor({ state: 'hidden' })
    assert.equal(await more.evaluate(el => el === document.activeElement), true, 'Android Back should dismiss More and return focus')
    await more.click()
    await menu.waitFor()
    await prayerTools.mouse.click(2, 2)
    await menu.waitFor({ state: 'hidden' })

    await moreTool('Prayer logs', 'logs')
    const chooseDate = prayerTools.getByRole('button', { name: 'Choose date', exact: true })
    await chooseDate.click()
    const dateSheet = sheet('Choose a log date')
    await assertPrayerSheet(dateSheet)
    await dateSheet.getByLabel('Date', { exact: true }).fill('2026-01-31')
    await dateSheet.getByRole('button', { name: 'Go to date', exact: true }).click()
    await chooseDate.click()
    await dateSheet.getByRole('button', { name: 'Next month', exact: true }).click()
    await dateSheet.getByText('February 2026', { exact: true }).waitFor()
    await dateSheet.getByRole('button', { name: /February 1, 2026/ }).click()
    await prayerTools.getByRole('button', { name: 'Edit Fajr status: Pending', exact: true }).click()
    const fajr = sheet('Edit Fajr status')
    await assertPrayerSheet(fajr)
    await fajr.getByRole('button', { name: 'Missed', exact: true }).click()
    await prayerTools.getByRole('button', { name: 'Edit Fajr status: Missed', exact: true }).waitFor()
    await prayerTools.getByRole('button', { name: 'View in calendar', exact: true }).click()
    await toolRoot('calendar').locator('.prayer-tool-hero').waitFor()
    await prayerTools.getByRole('button', { name: /February 1, 2026/ }).click()
    const calendarDay = prayerTools.getByRole('dialog', { name: /February 1, 2026/ })
    await assertPrayerSheet(calendarDay)
    await calendarDay.getByText('Missed', { exact: true }).waitFor()
    await calendarDay.getByRole('button', { name: 'Open in prayer logs', exact: true }).click()
    await prayerTools.getByRole('button', { name: 'Edit Fajr status: Missed', exact: true }).waitFor()

    await moreTool('Prayer settings', 'preferences')
    const manualPicker = prayerTools.getByRole('button', { name: 'Set manual location', exact: true })
    await manualPicker.click()
    const location = sheet('Manual prayer location')
    await assertPrayerSheet(location)
    await prayerTools.setViewportSize({ width: 320, height: 390 })
    await prayerTools.waitForFunction(() => document.querySelector('.prayer-dialog[open]')?.hasAttribute('data-compact'))
    await assertPrayerSheet(location)
    await location.getByLabel('Latitude', { exact: true }).fill('100')
    await location.getByRole('button', { name: 'Save manual location', exact: true }).click()
    assert.equal(await location.isVisible(), true, 'Invalid coordinates should not be committed')
    await pressAppBack()
    await location.waitFor({ state: 'hidden' })
    await toolRoot('preferences').waitFor()
    assert.equal(await manualPicker.evaluate(el => el === document.activeElement), true, 'Closing the short sheet returns focus to the trigger')
    await prayerTools.setViewportSize({ width: 320, height: 844 })
    await manualPicker.click()
    await location.getByLabel('Latitude', { exact: true }).fill('24.1')
    await location.getByLabel('Longitude', { exact: true }).fill('90.2')
    const zone = location.getByLabel('Time zone at these coordinates', { exact: true })
    if (await zone.evaluate(el => el instanceof HTMLSelectElement)) await zone.selectOption('Asia/Dhaka')
    else await zone.fill('Asia/Dhaka')
    await location.getByRole('button', { name: 'Save manual location', exact: true }).click()
    await location.waitFor({ state: 'hidden' })
    await prayerTools.getByText('Manual location saved. GPS is off.', { exact: true }).waitFor()

    await moreTool('Tasbih', 'tasbih')
    await prayerTools.getByRole('button', { name: 'Add custom zikr', exact: true }).click()
    const zikr = sheet('Add custom zikr')
    await assertPrayerSheet(zikr)
    await zikr.getByLabel('Arabic text', { exact: true }).fill('سبحان الله')
    await zikr.getByLabel('Target', { exact: true }).fill('-1')
    await zikr.getByRole('button', { name: 'Save zikr', exact: true }).click()
    assert.equal(await zikr.isVisible(), true, 'A nonpositive Tasbih target cannot be saved')
    await zikr.getByLabel('Target', { exact: true }).fill('2')
    await zikr.getByRole('button', { name: 'Save zikr', exact: true }).click()
    await zikr.waitFor({ state: 'hidden' })
    const count = prayerTools.getByRole('button', { name: 'Count +1', exact: true })
    await count.click()
    await count.click()
    assert.equal(await count.isEnabled(), false, 'Tasbih stops at the configured target')
    const countAtTarget = await prayerTools.evaluate(() => localStorage.getItem('tasbihData'))
    await prayerTools.getByRole('button', { name: 'Reset count', exact: true }).click()
    const resetCount = prayerTools.getByRole('alertdialog', { name: 'Reset this count?', exact: true })
    await assertPrayerSheet(resetCount)
    await pressAppBack()
    await resetCount.waitFor({ state: 'hidden' })
    assert.equal(await prayerTools.evaluate(() => localStorage.getItem('tasbihData')), countAtTarget)

    await moreTool('Duas & zikr', 'dua')
    await prayerTools.getByRole('button', { name: 'Add custom dua', exact: true }).click()
    const newDua = sheet('Add custom dua')
    await assertPrayerSheet(newDua)
    await newDua.getByLabel('Arabic text', { exact: true }).fill('رب اغفر لي')
    await newDua.getByLabel('Translation', { exact: true }).fill('My Lord, forgive me.')
    await newDua.getByRole('button', { name: 'Save dua', exact: true }).click()
    await newDua.waitFor({ state: 'hidden' })
    await prayerTools.getByText('My Lord, forgive me.', { exact: true }).waitFor()
    await prayerTools.getByRole('button', { name: 'Mark as read', exact: true }).click()
    await prayerTools.getByRole('button', { name: 'Mark as unread', exact: true }).waitFor()
    await prayerTools.getByRole('button', { name: 'Remove dua', exact: true }).click()
    const removeDua = prayerTools.getByRole('alertdialog', { name: 'Remove this dua?', exact: true })
    await assertPrayerSheet(removeDua)
    await pressAppBack()
    await removeDua.waitFor({ state: 'hidden' })
    await prayerTools.getByText('My Lord, forgive me.', { exact: true }).waitFor()

    await moreTool('Insights', 'insights')
    const reportMonth = prayerTools.getByTestId('insights-month')
    assert.equal(await reportMonth.inputValue(), '2026-03', 'The report opens in the prayer location’s month, not the device’s')
    await reportMonth.selectOption('2026-02')
    const missedDay = prayerTools.getByTestId('insights-heatmap').locator('button[data-date="2026-02-01"]')
    assert.equal(await missedDay.getAttribute('data-state'), 'missed')
    await missedDay.click()
    await assertPrayerSheet(prayerTools.getByRole('dialog', { name: /February 1, 2026/ }))
    await pressAppBack()
    await prayerTools.locator('.prayer-dialog[open]').waitFor({ state: 'hidden' })

    await toolNav.getByRole('button', { name: 'Quran', exact: true }).click()
    const surahSearch = prayerTools.getByRole('searchbox', { name: 'Search surahs', exact: true })
    await surahSearch.fill('১')
    await prayerTools.getByRole('button', { name: 'Read Al-Fatihah', exact: true }).click()
    await prayerTools.locator('.qz-reading-toolbar').waitFor()
    assert.equal(await prayerTools.evaluate(() => window.testRecitation.urls.length), 0, 'Opening a surah to read should be silent')
    const readingOptions = prayerTools.getByRole('button', { name: 'Reading options', exact: true })
    await readingOptions.click()
    const readerOptions = sheet('Reading options')
    await assertPrayerSheet(readerOptions)
    await readerOptions.getByRole('radio', { name: 'Night Mode', exact: true }).check()
    await pressAppBack()
    await readerOptions.waitFor({ state: 'hidden' })
    assert.equal(await readingOptions.evaluate(el => el === document.activeElement), true)
    const nightVerse = prayerTools.locator('.qv-reader[data-reading-theme="night"] [data-quran-ayah="1"]')
    assert.ok(await nightVerse.evaluate(el => {
      const sample = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
      const luminance = color => {
        sample.clearRect(0, 0, 1, 1)
        sample.fillStyle = color
        sample.fillRect(0, 0, 1, 1)
        return [0.2126, 0.7152, 0.0722].reduce((sum, factor, i) => {
          const v = sample.getImageData(0, 0, 1, 1).data[i] / 255
          return sum + factor * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
        }, 0)
      }
      const fg = luminance(getComputedStyle(el.querySelector('[lang="ar"]')).color)
      const bg = luminance(getComputedStyle(el).backgroundColor)
      return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05) >= 4.5
    }), 'Night verses need readable text even when the app is using its light theme')
    await prayerTools.getByRole('button', { name: 'Play ayah 1', exact: true }).click()
    const retryAudio = prayerTools.getByRole('button', { name: 'Retry audio', exact: true })
    await retryAudio.waitFor()
    await prayerTools.evaluate(() => { window.testRecitation.fail = false })
    await retryAudio.click()
    const pauseAudio = prayerTools.getByRole('button', { name: 'Pause recitation', exact: true })
    await pauseAudio.click()
    await prayerTools.getByRole('button', { name: 'Resume recitation', exact: true }).waitFor()
    assert.ok(await prayerTools.evaluate(() => window.testRecitation.urls.every(url => url.endsWith('/001001.mp3'))))
    const player = prayerTools.getByRole('group', { name: 'Recitation controls', exact: true })
    await player.evaluate(el => { el.dataset.kept = 'yes' })
    await player.getByRole('button', { name: 'Next surah', exact: true }).waitFor()
    await player.getByRole('button', { name: 'Next ayah', exact: true }).click()
    await player.getByText(/Ayah 2 of 7/).waitFor()
    await pauseAudio.waitFor()
    assert.equal(await player.getAttribute('data-kept'), 'yes', 'Moving to another ayah must keep the same player open')
    await prayerTools.getByRole('button', { name: 'Stop recitation', exact: true }).click()
    await prayerTools.locator('[data-quran-ayah="4"]').evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await prayerTools.waitForFunction(() => JSON.parse(localStorage.getItem('namaz-quran-state'))?.state?.lastRead?.ayah > 1)
    const position = await prayerTools.evaluate(() => JSON.parse(localStorage.getItem('namaz-quran-state')).state.lastRead.ayah)
    await pressAppBack()
    await surahSearch.waitFor()
    await toolRoot('quran').waitFor()
    await surahSearch.fill('')
    await prayerTools.getByRole('button', { name: 'Continue Reading', exact: true }).click()
    await prayerTools.locator(`.qv-reader [data-quran-ayah="${position}"]`).waitFor()
    assert.equal(await prayerTools.evaluate(() => JSON.parse(localStorage.getItem('namaz-quran-state')).state.lastRead.ayah), position)
    await pressAppBack()
    await surahSearch.waitFor()
    await pressAppBack()
    await prayerTools.getByRole('heading', { name: 'Namaz', exact: true }).waitFor()

    assert.deepEqual([...androidTools.external].filter(host => host !== 'everyayah.com'), [], 'Prayer tools should work from local test fixtures without live providers')
    await androidTools.context.close()
    console.log('PASS: Android-style Back, responsive prayer sheets, local log, tasbih, dua and Quran workflows')

    const locationDevice = await open(320, {
      ...base,
      'namaz-settings': JSON.stringify({ version: 3, state: { autoDetectLocation: false,
        location: { latitude: 23.81, longitude: 90.41, source: 'manual', timezone: 'Asia/Dhaka' } } }),
    }, true)
    await locationDevice.context.addInitScript(() => {
      window.locationFixture = { accuracy: 8, fixes: 0, lookups: [] }
      window.Capacitor = {
        PluginHeaders: [
          { name: 'Geolocation', methods: ['checkPermissions', 'getCurrentPosition'].map(name => ({ name, rtype: 'promise' })) },
          { name: 'PrayerAddress', methods: [{ name: 'reverse', rtype: 'promise' }] },
        ],
        async nativePromise(plugin, method, options) {
          const fixture = window.locationFixture
          if (plugin === 'Geolocation' && method === 'checkPermissions') return { location: 'granted', coarseLocation: 'granted' }
          if (plugin === 'Geolocation' && method === 'getCurrentPosition') {
            if (!options.enableHighAccuracy || options.maximumAge !== 0) throw new Error('Expected a fresh high-accuracy fix')
            fixture.fixes++
            return { coords: { latitude: 23.81234, longitude: 90.41234, accuracy: fixture.accuracy } }
          }
          if (plugin === 'PrayerAddress' && method === 'reverse') {
            fixture.lookups.push(options)
            return new Promise(resolve => { fixture.resolve = resolve })
          }
          throw new Error(`Unexpected native call: ${plugin}.${method}`)
        },
      }
    })
    const geo = locationDevice.page
    await geo.goto(origin + '/namaz/')
    const geoNav = geo.getByRole('navigation', { name: 'Prayer sections', exact: true })
    async function openPrayerLocation() {
      await geoNav.getByRole('button', { name: 'More', exact: true }).click()
      await geo.getByRole('dialog', { name: 'More prayer tools', exact: true }).getByRole('button', { name: 'Prayer settings', exact: true }).click()
      await geo.getByRole('region', { name: 'Prayer location', exact: true }).waitFor()
    }
    await openPrayerLocation()
    const locationCard = geo.getByRole('region', { name: 'Prayer location', exact: true })
    assert.deepEqual(await geo.evaluate(() => ({ fixes: window.locationFixture.fixes, queries: window.locationFixture.lookups.length })), { fixes: 0, queries: 0 })
    const completeLookup = async (index, address) => {
      await geo.waitForFunction(n => window.locationFixture.lookups.length === n, index)
      await geo.evaluate(data => { window.locationFixture.resolve(data) }, address)
    }
    const fullAddress = { houseNumber: '27/A', road: 'Example Road', neighborhood: 'Test Sector', city: 'Dhaka', postalCode: '1207', country: 'Bangladesh',
      latitude: 23.81239, longitude: 90.41234 }
    await locationCard.getByRole('switch', { name: 'Use device location', exact: true }).click()
    await locationCard.getByText('Looking up the nearby address…', { exact: true }).waitFor()
    await locationCard.getByText('23.81234, 90.41234', { exact: true }).waitFor()
    await completeLookup(1, { matches: [{ city: 'Dhaka' }, { ...fullAddress, houseNumber: '99', latitude: 23.81834 }, fullAddress] })
    const detailed = '27/A Example Road, Test Sector, Dhaka 1207, Bangladesh'
    await locationCard.getByText(detailed, { exact: true }).waitFor()
    await locationCard.getByText('GPS accuracy: ±8 m', { exact: true }).waitFor()
    assert.deepEqual(await geo.evaluate(() => window.locationFixture.lookups[0]), { latitude: 23.81234, longitude: 90.41234, language: 'en' })
    assert.equal(await geo.evaluate(() => localStorage.getItem('namaz-settings').includes('Example Road')), false)
    await geoNav.getByRole('button', { name: 'Times', exact: true }).click()
    await geo.locator('.sahn-horizon').getByText(detailed, { exact: true }).waitFor()
    assert.ok(await geo.locator('.shell-content').evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'The detailed address fits the narrow dashboard')
    await openPrayerLocation()

    const refreshGps = locationCard.getByRole('button', { name: 'Refresh GPS', exact: true })
    await geo.evaluate(() => { window.locationFixture.accuracy = 380 })
    await refreshGps.click()
    await completeLookup(2, fullAddress)
    await locationCard.getByText('Test Sector, Dhaka, Bangladesh', { exact: true }).waitFor()
    await locationCard.getByText('Approximate area from GPS', { exact: true }).waitFor()
    assert.equal(await locationCard.getByText(detailed, { exact: true }).count(), 0)
    await locationDevice.context.route('https://photon.komoot.io/reverse?**', route => route.fulfill({ json: { features: [] } }))
    await locationCard.getByRole('button', { name: 'Location details', exact: true }).click()
    const nativePlaceSheet = geo.getByRole('dialog', { name: 'Location details', exact: true })
    await nativePlaceSheet.getByRole('button', { name: 'Look up online', exact: true }).click()
    await nativePlaceSheet.getByText('No more detailed match was found online. Showing the nearest known place.', { exact: true }).waitFor()
    await nativePlaceSheet.getByText('Test Sector, Dhaka, Bangladesh', { exact: true }).waitFor()
    await nativePlaceSheet.getByRole('button', { name: 'Close', exact: true }).click()

    await refreshGps.click()
    await completeLookup(3, { matches: [{}, { road: 'Sample Lane', houseNumber: '90', country: 'Bangladesh' }] })
    await locationCard.getByText('Sample Lane, Bangladesh', { exact: true }).waitFor()
    await locationCard.getByText('Nearby mapped place, not an exact address', { exact: true }).waitFor()
    assert.equal(await locationCard.getByText(/90 Sample Lane/).count(), 0)

    await refreshGps.click()
    await completeLookup(4, {})
    await locationCard.getByText('No address found. GPS coordinates are in use.', { exact: true }).waitFor()

    await geo.evaluate(() => { window.locationFixture.accuracy = 8 })
    await refreshGps.click()
    await geo.waitForFunction(() => window.locationFixture.lookups.length === 5)
    await locationCard.getByRole('button', { name: 'Set manual location', exact: true }).click()
    const replaceLocation = geo.getByRole('dialog', { name: 'Manual prayer location', exact: true })
    await replaceLocation.getByLabel('Latitude', { exact: true }).fill('23.9')
    await replaceLocation.getByRole('button', { name: 'Save manual location', exact: true }).click()
    await replaceLocation.waitFor({ state: 'hidden' })
    await completeLookup(5, fullAddress)
    await locationCard.getByText('23.90000, 90.41234', { exact: true }).waitFor()
    assert.equal(await locationCard.getByText(detailed, { exact: true }).count(), 0)
    assert.deepEqual([...locationDevice.external], [], 'GPS does not send coordinates to an app-managed web geocoder')
    await locationDevice.context.close()
    console.log('PASS: Android GPS label, accuracy, approximate and missing addresses, and late-result isolation')

    const onlinePlace = await open(320, { ...base, 'namaz-settings': JSON.stringify({ version: 3, state: { autoDetectLocation: true,
      calculationMethod: 2, madhab: 'shafi', location: { latitude: 23.81, longitude: 90.41, timezone: 'Asia/Dhaka', source: 'manual' } } }) })
    const placePage = onlinePlace.page
    const placeRequests = []
    await onlinePlace.context.grantPermissions(['geolocation'], { origin })
    await onlinePlace.context.setGeolocation({ latitude: 23.81234, longitude: 90.41234, accuracy: 160 })
    await onlinePlace.context.route('https://photon.komoot.io/reverse?**', async route => {
      placeRequests.push(new URL(route.request().url()))
      await route.fulfill({ json: { features: [{ properties: {} }, { properties: { name: 'Sample House', housenumber: '27', street: 'Road 12', district: 'Test Sector', city: 'Dhaka', country: 'Bangladesh' } }] } })
    })
    await placePage.clock.install({ time: new Date('2026-12-07T08:10:00Z') })
    await placePage.goto(origin + '/namaz/')
    const placeCard = placePage.locator('.sahn-horizon')
    await placeCard.getByText('GPS accuracy: ±160 m', { exact: true }).waitFor()
    await placeCard.getByText('Find a place name in details', { exact: true }).waitFor()
    assert.match(await placeCard.locator('time').innerText(), /\d{1,2}:\d{2}\s+PM$/, 'Afternoon schedule should display PM')
    assert.equal(await placeCard.getByText('23.81234, 90.41234', { exact: true }).count(), 0, 'The main card should keep raw coordinates in the details sheet')
    assert.equal(placeRequests.length, 0, 'Getting GPS should not call the external lookup')
    await placeCard.getByRole('button', { name: 'Location details', exact: true }).click()
    const placeSheet = placePage.getByRole('dialog', { name: 'Location details', exact: true })
    await assertPrayerSheet(placeSheet)
    await placeSheet.getByText('23.81234, 90.41234', { exact: true }).waitFor()
    await placeSheet.getByText(/sends this GPS position to Photon/).waitFor()
    assert.equal(placeRequests.length, 0, 'Opening the sheet alone should not share coordinates')
    await placeSheet.getByRole('button', { name: 'Look up online', exact: true }).click()
    await placeSheet.getByText('Test Sector, Dhaka, Bangladesh', { exact: true }).waitFor()
    assert.equal(placeRequests.length, 1)
    assert.equal(placeRequests[0].searchParams.get('limit'), '5')
    assert.equal(placeRequests[0].searchParams.get('lat'), '23.812')
    assert.equal(placeRequests[0].searchParams.get('lon'), '90.412')
    await placeSheet.getByRole('button', { name: 'Close', exact: true }).click()
    await placeCard.getByText('Test Sector, Dhaka, Bangladesh', { exact: true }).waitFor()
    await placeCard.getByText('Approximate area', { exact: true }).waitFor()
    assert.equal(await placeCard.getByText(/Sample House|Road 12/).count(), 0)
    assert.equal(await placePage.evaluate(() => localStorage.getItem('namaz-settings').includes('Test Sector')), false)
    assert.ok(await placePage.locator('.shell-content').evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'The prayer card and location name fit at 320px')
    assert.deepEqual([...onlinePlace.external], [], 'The map lookup was intercepted; no real GPS query was sent')
    await onlinePlace.context.close()
    console.log('PASS: 12-hour prayer card and explicit rounded address fallback without a native geocoder')

    const commands = await open(320, { ...base, 'selfsync-money-v2': JSON.stringify({ version: 0, state: { wallets: planWallets, transactions: [] } }) }, true)
    const cp = commands.page
    await commands.context.addInitScript(() => {
      window.commandVoiceFixture = { requests: [], cancellations: 0, settings: [] }
      window.Capacitor = {
        PluginHeaders: [{ name: 'CommandVoice', methods: [
          ...['availability', 'recognize', 'cancel', 'openSettings', 'removeListener'].map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' },
        ] }],
        nativeCallback(plugin, method, options, callback) {
          if (plugin === 'CommandVoice' && method === 'addListener' && options.eventName === 'voiceState') window.commandVoiceFixture.status = callback
          return 'command-voice-state'
        },
        async nativePromise(plugin, method, options) {
          if (plugin !== 'CommandVoice') throw new Error('Unexpected plugin in command fixture')
          if (method === 'availability') return { onDevice: true, system: true }
          if (method === 'cancel') { window.commandVoiceFixture.cancellations++; return }
          if (method === 'openSettings') { window.commandVoiceFixture.settings.push(options.target); return { opened: true } }
          if (method === 'removeListener') return
          window.commandVoiceFixture.requests.push(options)
          return new Promise(resolve => { window.commandVoiceFixture.finish = resolve })
        },
      }
    })
    await cp.goto(origin + '/home/')
    const launcher = cp.getByRole('button', { name: 'Command', exact: true })
    await launcher.click()
    const commandPanel = cp.getByRole('dialog', { name: 'Command', exact: true })
    const commandText = commandPanel.getByLabel('Command text', { exact: true })
    const commandReview = commandPanel.getByRole('button', { name: 'Review command', exact: true })
    const commandMoney = () => cp.evaluate(() => JSON.parse(localStorage.getItem('selfsync-money-v2')).state)
    const commandStep = () => commandPanel.getByRole('list', { name: 'Command progress', exact: true }).locator('[aria-current="step"]')
    await cp.setViewportSize({ width: 320, height: 390 })
    await assertPrayerSheet(commandPanel)
    await commandText.fill('Add 1000 or 500 taka income today')
    await commandReview.click()
    await commandPanel.getByRole('alert').waitFor()
    assert.equal((await commandMoney()).transactions.length, 0)
    await commandText.fill('ajke 1000 taka income hoyece, eita add koro')
    await commandReview.click()
    await commandPanel.getByRole('heading', { name: 'Review income', exact: true }).waitFor()
    await commandPanel.getByText('Not saved yet', { exact: true }).waitFor()
    assert.match(await commandStep().innerText(), /Review/)
    assert.equal(await commandPanel.getByLabel('Amount (BDT)', { exact: true }).inputValue(), '1000')
    const incomeWallet = commandPanel.getByRole('combobox', { name: 'Wallet', exact: true })
    assert.equal(await incomeWallet.inputValue(), 'default')
    assert.equal(await incomeWallet.locator('option[value="dollars"]').count(), 0)
    assert.equal((await commandMoney()).transactions.length, 0, 'Parsing or reviewing does not post income')
    await commandPanel.getByRole('button', { name: 'Save income', exact: true }).evaluate(button => {
      const form = button.form
      form.requestSubmit(button)
      form.requestSubmit(button)
    })
    await commandPanel.getByRole('heading', { name: 'Income added', exact: true }).waitFor()
    await commandPanel.getByText('Saved to Money', { exact: true }).waitFor()
    assert.match(await commandStep().innerText(), /Result/)
    const commandPosted = await commandMoney()
    assert.equal(commandPosted.transactions.length, 1)
    assert.equal(commandPosted.transactions[0].amount, 1000)
    assert.equal(commandPosted.wallets.find(w => w.id === 'default').balance, 6000)
    await commandPanel.getByRole('button', { name: 'Undo income', exact: true }).click()
    await commandPanel.getByRole('heading', { name: 'Income undone', exact: true }).waitFor()
    assert.equal((await commandMoney()).transactions.length, 0)
    assert.equal((await commandMoney()).wallets.find(w => w.id === 'default').balance, 5000)

    await commandPanel.getByRole('button', { name: 'Close command', exact: true }).click()
    await commandPanel.waitFor({ state: 'hidden' })
    await cp.getByRole('button', { name: 'Voice command', exact: true }).click()
    const mic = commandPanel.getByRole('button', { name: 'Start listening', exact: true })
    await commandPanel.getByText('Voice is ready', { exact: true }).waitFor()
    assert.equal(await commandPanel.getByRole('button', { name: 'Voice', exact: true }).getAttribute('aria-pressed'), 'true')
    assert.equal(await cp.evaluate(() => window.commandVoiceFixture.requests.length), 0, 'Opening Voice must not start the microphone')
    await commandPanel.getByLabel('Speech language', { exact: true }).selectOption('bn')
    await mic.click()
    await commandPanel.getByText('Preparing microphone…', { exact: true }).waitFor()
    await cp.waitForFunction(() => typeof window.commandVoiceFixture.finish === 'function' && typeof window.commandVoiceFixture.status === 'function')
    const signal = (phase, stale = false) => cp.evaluate(({ phase, stale }) => {
      const fixture = window.commandVoiceFixture
      fixture.status({ phase, requestId: stale ? 'old-attempt' : fixture.requests.at(-1).requestId })
    }, { phase, stale })
    await signal('listening', true)
    assert.equal(await commandPanel.getByText('Listening…', { exact: true }).count(), 0, 'A stale attempt must not announce listening')
    await signal('permission')
    await commandPanel.getByText('Waiting for microphone permission…', { exact: true }).waitFor()
    await signal('listening')
    await commandPanel.getByText('Listening…', { exact: true }).waitFor()
    assert.equal(await commandPanel.locator('.cmd-voice-wave i').first().evaluate(el => getComputedStyle(el).animationName), 'none')
    await signal('processing')
    await commandPanel.getByText('Processing speech…', { exact: true }).waitFor()
    await cp.evaluate(() => window.commandVoiceFixture.finish({ status: 'ok', text: 'আজ এক হাজার টাকা আয় হয়েছে' }))
    await commandPanel.getByText('Transcript ready', { exact: true }).waitFor()
    await commandPanel.getByText(/check what was heard/i).waitFor()
    assert.equal(await commandText.inputValue(), 'আজ এক হাজার টাকা আয় হয়েছে')
    assert.equal((await commandMoney()).transactions.length, 0, 'A final voice transcript is editable, never a save action')
    assert.deepEqual(await cp.evaluate(() => window.commandVoiceFixture.requests.map(({ language, mode }) => ({ language, mode }))), [{ language: 'bn', mode: 'on-device' }])
    await commandReview.click()
    await commandPanel.getByRole('heading', { name: 'Review income', exact: true }).waitFor()
    await commandPanel.getByRole('button', { name: 'Save income', exact: true }).click()
    await commandPanel.getByRole('heading', { name: 'Income added', exact: true }).waitFor()
    assert.equal((await commandMoney()).transactions.length, 1)

    await commandPanel.getByRole('button', { name: 'New command', exact: true }).click()
    await mic.click()
    await cp.waitForFunction(() => window.commandVoiceFixture.requests.length === 2)
    await cp.evaluate(() => window.commandVoiceFixture.finish({ status: 'permission-denied' }))
    await commandPanel.getByText('Microphone permission needed', { exact: true }).waitFor()
    await commandPanel.getByRole('button', { name: 'Microphone settings' }).click()
    assert.deepEqual(await cp.evaluate(() => window.commandVoiceFixture.settings), ['microphone'])
    await mic.click()
    await cp.waitForFunction(() => window.commandVoiceFixture.requests.length === 3)
    await commandPanel.getByRole('button', { name: 'Cancel voice', exact: true }).click()
    await commandPanel.getByText('Voice stopped. No command was sent.', { exact: true }).waitFor()
    await cp.evaluate(() => window.commandVoiceFixture.finish({ status: 'ok', text: 'Add 500 taka income today' }))
    assert.equal(await commandText.inputValue(), '', 'A late transcript may not replace text after cancel')
    assert.equal((await commandMoney()).transactions.length, 1)
    await commandText.fill('Clean my spam folder')
    await commandReview.click()
    await commandPanel.getByRole('heading', { name: 'Review Gmail Spam', exact: true }).waitFor()
    // This fixture has no GmailConsent plugin, so a configured build is still unavailable, for a different reason.
    await commandPanel.getByText(expectAndroidGmail ? /does not include separate Gmail consent/ : /Gmail is not configured in this Android build/).waitFor()
    assert.equal(await commandPanel.getByRole('button', { name: 'Review Spam in Mail', exact: true }).count(), 0)
    await cp.keyboard.press('Escape')
    await commandPanel.waitFor({ state: 'hidden' })
    assert.ok(await cp.getByRole('button', { name: 'Voice command', exact: true }).evaluate(el => el === document.activeElement))
    assert.deepEqual([...commands.external], [], 'Command parsing and tested voice must not call an AI endpoint or Gmail')
    await commands.context.close()
    const noVoice = await open(320, base, true)
    await noVoice.page.goto(origin + '/home/')
    await noVoice.page.getByRole('button', { name: 'Voice command', exact: true }).click()
    const fallbackPanel = noVoice.page.getByRole('dialog', { name: 'Command', exact: true })
    await fallbackPanel.getByText('Use your keyboard microphone', { exact: true }).waitFor()
    await fallbackPanel.getByRole('button', { name: 'Open keyboard', exact: true }).click()
    assert.ok(await fallbackPanel.getByLabel('Command text', { exact: true }).evaluate(el => el === document.activeElement))
    await fallbackPanel.getByRole('button', { name: 'Voice settings', exact: true }).click()
    await fallbackPanel.getByText(/Open Android keyboard settings/).waitFor()
    await noVoice.context.close()
    console.log('PASS: visible Voice entry, native listening and processing, confirmed Money outcome, cancellation and missing-voice fallback')

    const maintenance = await open(320, {
      'selfsync-settings': JSON.stringify({ version: 1, state: { language: 'en', notificationsEnabled: true, notificationCategories: { prayer: true }, calculatorEnabled: false } }),
      'namaz-settings': JSON.stringify({ version: 3, state: { azanEnabled: true, remindersEnabled: false, calculationMethod: 2, madhab: 'shafi', autoDetectLocation: false,
        location: { latitude: 23.81, longitude: 90.41, source: 'manual', timezone: 'Asia/Dhaka' } } }),
    }, true)
    const upkeep = maintenance.page
    await maintenance.context.addInitScript(() => {
      window.Capacitor = {
        PluginHeaders: [{ name: 'AzanNative', methods: ['replacePlan', 'readMarks', 'clearMarks'].map(name => ({ name, rtype: 'promise' })) },
          { name: 'LocalNotifications', methods: ['getPending', 'cancel', 'checkPermissions'].map(name => ({ name, rtype: 'promise' })) },
          { name: 'NativeFileSave', methods: [{ name: 'saveText', rtype: 'promise' }] }],
        async nativePromise(plugin, method, options) {
          if (plugin === 'AzanNative' && method === 'replacePlan') {
            window.testAnnualAzan = options
            const armed = options.items.slice(0, 8).map(({ id, time }) => ({ id, time }))
            return { status: armed.length ? 'ready' : 'empty', count: armed.length, armed, blockedKinds: [], coverage: options.coverage }
          }
          if (plugin === 'AzanNative' && method === 'readMarks') return { ids: window.testClearedMarks ? [] : ['prayer:2026-01-02:asr:azan'] }
          if (plugin === 'AzanNative' && method === 'clearMarks') { window.testClearedMarks = options.ids; return }
          if (plugin === 'LocalNotifications' && method === 'getPending') return { notifications: [] }
          if (plugin === 'LocalNotifications' && method === 'checkPermissions') return { display: 'granted' }
          if (plugin === 'LocalNotifications' && method === 'cancel') return
          if (plugin === 'NativeFileSave' && method === 'saveText') {
            window.testEncryptedBackup = options
            return { filename: options.filename, uri: 'content://fixture/backup' }
          }
          throw new Error(`Unexpected backup fixture call: ${plugin}.${method}`)
        },
      }
    })
    await upkeep.clock.install({ time: new Date('2026-12-08T05:00:00Z') })
    await upkeep.goto(`${origin}/settings/`)
    await upkeep.waitForFunction(() => window.testAnnualAzan?.items.length > 1800)
    const armedPlan = await upkeep.evaluate(() => window.testAnnualAzan)
    assert.deepEqual(armedPlan.coverage, { from: '2026-12-08', through: '2027-12-08', timezone: 'Asia/Dhaka', language: 'en' })
    assert.ok(armedPlan.items.every(item => item.kind === 'azan' && item.time % 60000 === 0))
    await upkeep.waitForFunction(() => window.testClearedMarks?.length === 1)
    assert.equal(await upkeep.evaluate(() => JSON.parse(localStorage.getItem('namaz-prayer-logs')).state.logs['2026-01-02'].asr.status), 'onTime', 'A notification answer must be saved before Android forgets it')

    const calcToggle = upkeep.getByRole('switch', { name: 'Floating calculator', exact: true })
    await calcToggle.click()
    const calc = upkeep.getByRole('button', { name: 'Open calculator', exact: true })
    await calc.waitFor()
    await upkeep.locator('nav.shell-nav').getByRole('link', { name: 'Today', exact: true }).click()
    assert.ok(await calc.evaluate(el => el.getBoundingClientRect().bottom <= document.querySelector('nav.shell-nav').getBoundingClientRect().top))
    await calc.click()
    const calcWindow = upkeep.getByRole('dialog', { name: 'Calculator', exact: true })
    await calcWindow.getByRole('button', { name: 'Close calculator', exact: true }).click()
    await calcWindow.waitFor({ state: 'hidden' })
    await upkeep.locator('nav.shell-nav').getByRole('link', { name: 'Settings', exact: true }).click()
    await calcToggle.click()
    await calc.waitFor({ state: 'hidden' })

    await upkeep.getByRole('button', { name: 'Save Backup via Android', exact: true }).click()
    const fileBackup = upkeep.getByRole('dialog', { name: 'Create Encrypted Backup', exact: true })
    await fileBackup.getByLabel('Backup password (at least 8 characters)', { exact: true }).fill('fixture-password')
    await fileBackup.getByLabel('Repeat backup password', { exact: true }).fill('fixture-password')
    await fileBackup.getByRole('button', { name: 'Save Encrypted File', exact: true }).click()
    await fileBackup.getByText(/does not verify a cloud upload/).waitFor()
    const savedCopy = await upkeep.evaluate(() => window.testEncryptedBackup)
    assert.match(savedCopy.filename, /^selfsync-backup-/)
    assert.deepEqual(Object.keys(JSON.parse(savedCopy.text)).sort(), ['encrypted', 'schema', 'version'])
    assert.ok(!savedCopy.text.includes('fixture-password'))
    assert.deepEqual([...maintenance.external], [], 'Android file backup should not request a Google token')
    await maintenance.context.close()
    console.log('PASS: pinned note footer, floating calculator, Android encrypted file export and annual prayer plan')

    assert.deepEqual(pageErrors, [], 'Unexpected uncaught browser errors')
  } finally { if (browser) await browser.close(); server.close() }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
