import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'

let input = ''
for await (const chunk of process.stdin) input += chunk
const { username, password, origin, output } = JSON.parse(input)
const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.AEGIS_BROWSER_PATH ?? '/usr/bin/firefox',
  headless: true,
})
try {
  const page = await browser.newPage()
  const errors = []
  const mutations = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (
      url.origin === origin &&
      url.pathname.startsWith('/api/v1/') &&
      url.pathname !== '/api/v1/auth/login' &&
      request.method() !== 'GET'
    ) {
      mutations.push(request.method() + ' ' + url.pathname)
    }
  })
  page.setDefaultTimeout(20000)
  await page.setViewport({ width: 1440, height: 1000 })
  const button = async (name) => {
    const handle = await page.waitForFunction(
      (name) =>
        [...document.querySelectorAll('button')].find(
          (button) => button.textContent.trim() === name && !button.disabled,
        ),
      {},
      name,
    )
    await handle.asElement().click()
    await handle.dispose()
  }
  const text = (value) =>
    page.waitForFunction(
      (value) => document.querySelector('main')?.textContent.includes(value),
      {},
      value,
    )
  const navigate = (hash) =>
    page.evaluate((hash) => {
      location.hash = hash
    }, hash)
  const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
  const snapshot = () =>
    page
      .waitForResponse(
        (response) =>
          response.url().includes('/catalog/attack/ics/coverage?') && response.status() === 200,
      )
      .then((response) => response.json())

  await page.goto(origin, { waitUntil: 'networkidle0' })
  await page.waitForSelector('input[autocomplete="username"]')
  await page.type('input[autocomplete="username"]', username)
  await page.type('input[type="password"]', password)
  await button('Entrar no workspace')
  await page.waitForSelector('main')
  await navigate('attack')
  await text('Enterprise v20.0')
  const initial = snapshot()
  await button('ICS')
  const active = await initial
  assert.equal(active.selection.domain, 'ics-attack')
  assert.equal(active.release.version, '20.1')
  assert.equal(active.counts.catalogued_techniques, 104)
  assert.equal(active.counts.evaluated_techniques, 0)
  assert.equal(active.counts.valid_tests, 0)
  assert.equal(active.counts.detected_percentage, null)
  await page.waitForSelector(
    '[aria-label="Técnicas de ICS por tática"] a[href^="https://attack.mitre.org/techniques/"]',
  )
  await text('Não avaliado')
  assert.ok(await noOverflow())
  await page.screenshot({ path: `${output}/ics-matriz-1440.png` })

  await page.select('select[aria-label="Filtrar por tática"]', 'inhibit-response-function')
  const narrowed = snapshot()
  await button('Aplicar filtros')
  const filtered = await narrowed
  assert.equal(filtered.selection.tactic, 'inhibit-response-function')
  assert.ok(
    filtered.counts.catalogued_techniques > 0 && filtered.counts.catalogued_techniques < 104,
  )
  assert.ok(filtered.items.every((item) => item.coverage === 'NOT_TESTED'))

  await navigate('coverage')
  await text('Cobertura de detecção')
  await text('Enterprise v20.0')
  await button('ICS')
  await text('Cobertura de detecção para ICS')
  await text('104 referências no filtro')
  await text('Sem denominador válido')
  await page.waitForSelector('.ics-snapshot pre')
  const coverage = await page.$eval('.ics-snapshot pre', (pre) => JSON.parse(pre.textContent))
  assert.equal(coverage.snapshot_sha256, active.snapshot_sha256)
  assert.deepEqual(coverage.selection, active.selection)
  await page.select('select[aria-label="Filtrar por estado no catálogo"]', 'revoked')
  const retired = snapshot()
  await button('Aplicar filtros')
  const revoked = await retired
  assert.equal(revoked.counts.matching_references, 9)
  assert.equal(revoked.counts.catalogued_techniques, 0)
  assert.ok(revoked.items.every((item) => item.coverage === null))
  await text('Não aplicável à release atual')
  await page.setViewport({ width: 390, height: 844 })
  await page.click('.ics-snapshot summary')
  await page.waitForSelector('.ics-snapshot[open] pre', { visible: true })
  assert.ok(await noOverflow())
  await page.screenshot({ path: `${output}/ics-cobertura-390.png` })
  await button('Enterprise')
  await text('Enterprise v20.0')
  assert.deepEqual(mutations, [])
  assert.deepEqual(errors, [])
  console.log(
    JSON.stringify({
      release: active.release.release_id,
      snapshot: active.snapshot_sha256,
      baseline: active.counts,
      filtered: filtered.counts,
      revoked: revoked.counts,
      viewport_widths: [1440, 390],
      application_mutations: mutations.length,
      javascript_errors: errors.length,
    }),
  )
} finally {
  await browser.close()
}
