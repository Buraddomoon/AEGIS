import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import puppeteer from 'puppeteer-core'
import {
  activate,
  assertViewport,
  contrastInBrowser,
  desktopNavigation,
  focusIs,
  matrixAndTable,
  mobileNavigation,
  verifyChartData,
} from './e2e-accessibility.mjs'

let input = ''
for await (const chunk of process.stdin) input += chunk
const { username, password, origin } = JSON.parse(input)
const browser = await puppeteer.launch({
  browser: process.env.AEGIS_BROWSER ?? 'firefox',
  executablePath: process.env.AEGIS_BROWSER_PATH ?? '/usr/bin/firefox',
  headless: true,
  extraPrefsFirefox: {
    'ui.primaryPointerCapabilities': 6,
    'ui.allPointerCapabilities': 6,
    'ui.prefersReducedMotion': 0,
  },
})
const page = await browser.newPage(),
  errors = []
await page.evaluateOnNewDocument(() => {
  const toBlob = Response.prototype.blob
  globalThis.__demoDownloads = new Map()
  Response.prototype.blob = async function () {
    const blob = await toBlob.call(this)
    if (this.url.startsWith(location.origin + '/api/')) {
      const digest = this.headers.get('x-aegis-report-sha256') ?? ''
      globalThis.__demoDownloads.set(this.url + digest, blob)
    }
    return blob
  }
})
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(20000)
await page.setViewport({ width: 1440, height: 1100, deviceScaleFactor: 1 })
let screenshotCount = 0,
  pdfExportCount = 0
const screenshotDirectory = process.env.AEGIS_E2E_SCREENSHOTS ?? '../../docs/images'
await mkdir(screenshotDirectory, { recursive: true })
async function activateLanguageTab() {
  await page.keyboard.press('Tab')
  if (await page.evaluate(() => document.activeElement.matches('.language-selector select'))) {
    await page.keyboard.press('Tab')
  }
}

async function button(text, selector = 'button') {
  console.log(JSON.stringify({ browserAction: 'button', label: text }))
  await page.bringToFront()
  await page.waitForFunction(
    (text, selector) =>
      [...document.querySelectorAll(selector)].some(
        (b) => b.textContent.trim() === text && !b.disabled,
      ),
    {},
    text,
    selector,
  )
  const handles = await page.$$(selector)
  for (const handle of handles)
    if (await handle.evaluate((el, text) => el.textContent.trim() === text, text)) {
      await handle.click()
      return
    }
  throw new Error('Button missing: ' + text)
}
async function text(value) {
  await page.waitForFunction(
    (t) => document.querySelector('main')?.textContent.includes(t),
    {},
    value,
  )
}
async function navigate(hash) {
  await page.evaluate((hash) => {
    location.hash = hash
  }, hash)
}
async function screenshot(name, preservePointer = false) {
  await page.bringToFront()
  // Toasts expire independently; resolve and dismiss the current node in one
  // turn so a disappearing notification cannot detach a cached handle.
  await page.evaluate(() =>
    document.querySelector('button[aria-label="Dispensar mensagem"]')?.click(),
  )
  if (!preservePointer) {
    await page.evaluate(() => {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    })
    await page.mouse.move(Math.min(1000, (page.viewport()?.width ?? 390) - 20), 25)
  }
  await page.waitForNetworkIdle({ idleTime: 100, timeout: 10000 })
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  await page.screenshot({ path: `${screenshotDirectory}/${name}.png`, fullPage: true })
  screenshotCount += 1
}
async function downloadBytes(response) {
  const bytes = await response.buffer()
  if (bytes.length > 0) return bytes
  // Chromium may hand attachments to the download manager before DevTools reads them.
  const key = response.url() + (response.headers()['x-aegis-report-sha256'] ?? '')
  await page.waitForFunction((key) => globalThis.__demoDownloads.has(key), {}, key)
  const payload = await page.evaluate(async (key) => {
    const blob = globalThis.__demoDownloads.get(key)
    globalThis.__demoDownloads.delete(key)
    return Array.from(new Uint8Array(await blob.arrayBuffer()))
  }, key)
  return Buffer.from(payload)
}
async function exportPdf(label, path, filename) {
  const waiting = page.waitForResponse(
    (r) => r.url().includes(path) && r.url().includes('format=pdf'),
  )
  await button(label)
  const response = await waiting
  assert.equal(response.status(), 200)
  assert.equal(response.headers()['content-type'], 'application/pdf')
  const bytes = await downloadBytes(response)
  assert.equal(bytes.subarray(0, 5).toString(), '%PDF-')
  assert.match(response.headers()['x-aegis-report-sha256'], /^[a-f0-9]{64}$/)
  await writeFile(`../../.local/e2e/${filename}.pdf`, bytes)
  pdfExportCount += 1
  const visibilityAfterDownload = await page.evaluate(() => document.visibilityState)
  // Firefox may focus its download UI; return as a user would before following
  // another run. TanStack Query deliberately pauses polling in a hidden tab.
  await page.bringToFront()
  assert.equal(await page.evaluate(() => document.visibilityState), 'visible')
  console.log(JSON.stringify({ pdfExport: filename, visibilityAfterDownload }))
}
async function verifyRecommendations(id) {
  await text('Recomendações por evidência')
  const source = await page.evaluate(async (id) => {
    const detail = await (await fetch(`/api/v1/executions/${id}`)).json()
    const historical = {}
    for (const format of ['json', 'html', 'pdf']) {
      const response = await fetch(`/api/v1/reports/${id}?format=${format}`)
      if (!response.ok) throw new Error('Historical export failed')
      historical[format] = Array.from(new Uint8Array(await response.arrayBuffer()))
    }
    return { analysis: detail.recommendation_analysis, historical }
  }, id)
  assert.equal(source.analysis.kind, 'new_analysis')
  assert.equal(source.analysis.synthetic, true)
  assert.equal(source.analysis.policy.version, 'aegis-recommendations/1')
  const codes = source.analysis.items.map((item) => item.code)
  for (const code of ['detected', 'observed_not_alerted', 'no_telemetry', 'inconclusive'])
    assert(codes.includes(code))
  for (const format of ['json', 'html', 'pdf']) {
    const waiting = page.waitForResponse(
      (response) =>
        response.url().includes(`/reports/${id}/recommendations?`) &&
        new URL(response.url()).searchParams.get('format') === format,
    )
    await button(`Exportar recomendações ${format.toUpperCase()}`)
    const response = await waiting
    assert.equal(response.status(), 200)
    assert.equal(
      new URL(response.url()).searchParams.get('expected_analysis_sha256'),
      source.analysis.integrity_sha256,
    )
    const bytes = await downloadBytes(response)
    await writeFile(`../../.local/e2e/recommendations.${format}`, bytes)
    if (format === 'json') assert.deepEqual(JSON.parse(bytes.toString()).analysis, source.analysis)
    if (format === 'html') assert(bytes.toString().includes(source.analysis.policy_sha256))
    if (format === 'pdf') {
      assert.equal(bytes.subarray(0, 5).toString(), '%PDF-')
      pdfExportCount += 1
    }
    await page.bringToFront()
  }
  const linked = source.analysis.items.find((item) => item.evidence.some((e) => e.event_present))
  assert(linked)
  await button(`Inspecionar evidência ${linked.evidence[0].event_id}`)
  await page.waitForSelector('dialog[open] pre')
  await page.click('dialog button[aria-label="Fechar"]')
  await page.evaluate(() => scrollTo(0, 0))
  await screenshot('recommendations')
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  await page.waitForFunction(
    () => document.querySelector('.sidebar').getBoundingClientRect().right <= 0,
    { polling: 100 },
  )
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await screenshot('recommendations-mobile')
  await page.setViewport({ width: 1440, height: 1100, deviceScaleFactor: 1 })
  const after = await page.evaluate(async (id) => {
    const historical = {}
    for (const format of ['json', 'html', 'pdf']) {
      const response = await fetch(`/api/v1/reports/${id}?format=${format}`)
      if (!response.ok) throw new Error('Historical export failed')
      historical[format] = Array.from(new Uint8Array(await response.arrayBuffer()))
    }
    return historical
  }, id)
  assert.deepEqual(after, source.historical)
  await page.bringToFront()
  assert.equal(await page.evaluate(() => document.visibilityState), 'visible')
  console.log(
    JSON.stringify({
      recommendations: 'VERIFIED',
      formats: ['json', 'html', 'pdf'],
      policy: source.analysis.policy.version,
      analysis_sha256: source.analysis.integrity_sha256,
    }),
  )
}
async function selectComparisonPair(before, after) {
  await page.waitForFunction(
    (id) => {
      const select = document.querySelector('.comparison-form select')
      return select && !select.disabled && [...select.options].some((o) => o.value === id)
    },
    {},
    before,
  )
  await page.select('.comparison-form select', before)
  await page.waitForFunction(
    (id) => {
      const select = [...document.querySelectorAll('.comparison-form select')][1]
      return select && !select.disabled && [...select.options].some((o) => o.value === id)
    },
    {},
    after,
  )
  const selects = await page.$$('.comparison-form select')
  await selects[1].select(after)
}
async function approveAndRun() {
  await button('Revisar e aprovar')
  await page.click('dialog input[type="checkbox"]')
  await button('Aprovar escopo', 'dialog button')
  // Native downloads/viewport changes can suspend animation frames in Firefox.
  // Check the same closed-dialog condition without depending on a repaint.
  await page.waitForFunction(() => !document.querySelector('dialog[open]'), { polling: 100 })
  await button('Confirmar e iniciar')
  await text('Execução e cleanup demonstrativos concluídos.')
  await text('Detectado')
  await text('Observado sem alerta')
  await text('Sem telemetria')
  await text('Inconclusivo')
}
try {
  await page.goto(origin, { waitUntil: 'networkidle0' })
  await page.waitForSelector('input[autocomplete="username"]')
  assert.equal(await page.$eval('html', (element) => element.lang), 'en')
  await page.select('.language-selector select', 'pt-BR')
  await page.waitForFunction(() => document.documentElement.lang === 'pt-BR')
  await screenshot('login')
  const contrast = await contrastInBrowser(page)
  await activateLanguageTab()
  await focusIs(page, 'input[autocomplete="username"]')
  await page.keyboard.type(username)
  await page.keyboard.press('Tab')
  await focusIs(page, 'input[autocomplete="current-password"]')
  await page.keyboard.type(password)
  await page.keyboard.press('Enter')
  await text('Visão geral')
  await desktopNavigation(page)
  await assertViewport(page, 'Visão geral a 1440px')
  // Firefox can leave the document unfocused after a native download.
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  await mobileNavigation(page)
  await screenshot('accessibility-mobile-table', true)
  await page.setViewport({ width: 1440, height: 1100, deviceScaleFactor: 1 })
  // Atomic uses official source bytes only as inert data in this disposable schema.
  const atomicFixture = JSON.parse(await readFile('../../fixtures/atomic/T1059.004.json', 'utf8'))
  const atomicBefore = await page.evaluate(async () => ({
    tests: await (await fetch('/api/v1/tests')).json(),
    runs: await (await fetch('/api/v1/executions')).json(),
  }))
  const atomicMutations = []
  const trackAtomic = (request) => {
    if (request.method() === 'POST') atomicMutations.push(new URL(request.url()).pathname)
  }
  page.on('request', trackAtomic)
  await navigate('tests')
  await button('Metadados Atomic')
  await text('Nenhum metadado Atomic encontrado')
  await button('Importar metadados Atomic')
  await page
    .locator('input[aria-label="Commit oficial informado"]')
    .fill('3c62c9701d1009b991ad0224606c762fa02ba513')
  await page
    .locator('input[aria-label="SHA256 do YAML"]')
    .fill('2a26f69f3fdcf6f3f2135d4405a184cfd365ed662c42f71fd4a1aa978b018021')
  // Native setter + input/change models a paste without Puppeteer textarea fill
  // updating React's value tracker before the input event in Firefox.
  await page.$eval(
    'textarea[aria-label="YAML Atomic"]',
    (el, content) => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, content)
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    },
    atomicFixture.content,
  )
  const atomicForm = await page.evaluate(async () => {
    const value = document.querySelector('textarea[aria-label="YAML Atomic"]').value
    const bytes = new TextEncoder().encode(value)
    return {
      length: bytes.length,
      hash: [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
        .map((v) => v.toString(16).padStart(2, '0'))
        .join(''),
      commit: document.querySelector('input[aria-label="Commit oficial informado"]').value,
      declared: document.querySelector('input[aria-label="SHA256 do YAML"]').value,
    }
  })
  assert.equal(
    atomicForm.hash,
    '2a26f69f3fdcf6f3f2135d4405a184cfd365ed662c42f71fd4a1aa978b018021',
    JSON.stringify(atomicForm),
  )
  const importedAtomic = page.waitForResponse(
    (r) => r.url().endsWith('/catalog/atomic/imports') && r.request().method() === 'POST',
  )
  await button('Importar somente metadados', 'dialog button')
  const importResponse = await importedAtomic
  assert.equal(importResponse.status(), 201, await importResponse.text())
  await page.waitForFunction(() => !document.querySelector('dialog[open]'))
  await text('17 metadados')
  const atomicEntries = await page.evaluate(async () =>
    (await fetch('/api/v1/catalog/atomic')).json(),
  )
  assert.equal(atomicEntries.total, 17)
  assert(
    atomicEntries.items.every(
      (item) => !item.executable && !item.approved && !item.available_for_new_scope,
    ),
  )
  const atomicEntry = atomicEntries.items[0]
  await page.locator('input[aria-label="Pesquisar Atomic"]').fill(atomicEntry.guid)
  await page.locator('input[aria-label="Plataforma Atomic"]').fill(atomicEntry.platforms[0])
  await button('Filtrar Atomic')
  await text('1 metadados')
  await button('Inspecionar ' + atomicEntry.name)
  await text(atomicEntry.guid)
  await text('2a26f69f3fdcf6f3f2135d4405a184cfd365ed662c42f71fd4a1aa978b018021')
  await page.type(
    'textarea[aria-label="Justificativa da revisão"]',
    'Revisão E2E de metadado; nenhuma autorização de execução.',
  )
  const reviewedAtomic = page.waitForResponse(
    (r) => r.url().endsWith('/reviews') && r.request().method() === 'POST',
  )
  await button('Registrar revisão de metadado', 'dialog button')
  assert.equal((await reviewedAtomic).status(), 201)
  await page.waitForFunction(() =>
    document.querySelector('dialog')?.textContent.includes('Metadado revisado'),
  )
  await page.$eval('dialog', (el) => {
    el.scrollTop = 0
  })
  await screenshot('atomic-metadata')
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  await page.$eval('dialog', (el) => {
    el.scrollTop = 0
  })
  await screenshot('atomic-metadata-mobile')
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.setViewport({ width: 1440, height: 1100, deviceScaleFactor: 1 })
  await page.click('dialog button[aria-label="Fechar"]')
  const atomicAfter = await page.evaluate(async () => ({
    tests: await (await fetch('/api/v1/tests')).json(),
    runs: await (await fetch('/api/v1/executions')).json(),
  }))
  assert.deepEqual(atomicAfter, atomicBefore)
  page.off('request', trackAtomic)
  assert.equal(atomicMutations.length, 2)
  assert(atomicMutations.every((path) => path.startsWith('/api/v1/catalog/atomic/')))
  await navigate('attack')
  await text('706 referências no estado selecionado')
  await text('Snapshot inicial distribuído')
  await button('Histórico do catálogo')
  await button('Inspecionar snapshot', 'dialog button')
  await page.waitForSelector('input[aria-label="Pesquisar no snapshot histórico"]')
  await page.locator('input[aria-label="Pesquisar no snapshot histórico"]').fill('T1059.004')
  await page.waitForFunction(() =>
    document.querySelector('dialog tbody')?.textContent.includes('Unix Shell'),
  )
  assert.match(
    await page.$eval('dialog', (el) => el.textContent),
    /não comprova execução ou detecção/,
  )
  await page.click('dialog button[aria-label="Fechar"]')
  await screenshot('attack-catalog')
  await matrixAndTable(page)
  await assertViewport(page, 'Matriz ATT&CK a 1440px')
  await navigate('campaigns')
  await page.waitForSelector('main .page-heading button')
  await activate(page, 'main .page-heading button')
  await focusIs(page, 'dialog[open] button[aria-label="Fechar"]')
  await page.keyboard.press('Escape')
  await focusIs(page, 'main .page-heading button')
  await page.keyboard.press('Enter')
  await focusIs(page, 'dialog[open] button[aria-label="Fechar"]')
  await page.keyboard.press('Tab')
  await focusIs(page, 'dialog input[minlength="3"]')
  await page.locator('dialog input[minlength="3"]').fill('Endpoint Detection Validation')
  await page.type(
    'dialog textarea',
    'Validar a correlação de processos e marcadores no Demo Lab, com evidências sintéticas e limitações explícitas.',
  )
  const labValue = await page.$eval('dialog select', (el) => el.options[1].value)
  await page.select('dialog select', labValue)
  await page.waitForFunction(
    () => document.querySelectorAll('dialog select')[1]?.options.length > 1,
  )
  const assetValue = await page.$$eval('dialog select', (elements) => elements[1].options[1].value)
  const assetSelect = (await page.$$('dialog select'))[1]
  await assetSelect.select(assetValue)
  await page.waitForSelector('dialog fieldset input[type="checkbox"]')
  const checks = await page.$$('dialog input[type="checkbox"]')
  for (const check of checks) await check.click()
  await activate(page, 'dialog button[type="submit"]:enabled')
  await page.waitForFunction(() => !document.querySelector('dialog[open]'))
  await page.waitForFunction(() =>
    [...document.querySelectorAll('[role="status"]')].some((el) =>
      el.textContent.includes('Campanha criada'),
    ),
  )
  await button('Solicitar execução')
  await page.waitForFunction(() => location.hash.includes('executions/'))
  const firstId = await page.evaluate(() => location.hash.split('/')[1])
  await approveAndRun()
  await screenshot('execution')
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  await navigate('overview')
  await text('4 testes concluídos')
  await verifyChartData(page, 1)
  await screenshot('accessibility-chart-data')
  await page.setViewport({ width: 1440, height: 1100, deviceScaleFactor: 1 })
  await navigate(`executions/${firstId}`)
  await text('Execução e cleanup demonstrativos concluídos.')
  const evidence = await page.$('.evidence-button')
  await evidence.click()
  await page.waitForSelector('dialog[open] pre')
  assert.match(await page.$eval('dialog pre', (el) => el.textContent), /"synthetic": true/)
  await page.click('dialog button[aria-label="Fechar"]')
  const response = page.waitForResponse((r) => r.url().includes(`/reports/${firstId}?format=json`))
  await button('JSON')
  assert.equal((await response).status(), 200)
  const report = await page.evaluate(
    async (id) => (await fetch('/api/v1/reports/' + id)).json(),
    firstId,
  )
  assert.equal(report.synthetic, true)
  assert.equal(report.run.executions.length, 4)
  assert.equal(report.report_version, '1.2')
  assert.equal(report.summary.planned_tests, 4)
  assert.equal(report.summary.completed_tests, 4)
  assert.equal(report.summary.valid_tests, 3)
  assert.equal(report.summary.detected_tests, 1)
  assert.equal(report.summary.excluded_tests, 1)
  assert.equal(report.summary.detected_percentage, 33.3)
  await exportPdf('Exportar PDF', `/reports/${firstId}?`, 'execution-report')
  await verifyRecommendations(firstId)
  await button('Repetir campanha')
  await page.waitForFunction((id) => location.hash !== `#executions/${id}`, {}, firstId)
  const secondId = await page.evaluate(() => location.hash.split('/')[1])
  await approveAndRun()
  await navigate('coverage')
  await text('Comparação entre execuções')
  await selectComparisonPair(firstId, secondId)
  await button('Comparar execuções')
  await text('Configurações equivalentes')
  assert.equal(await page.$eval('tbody', (el) => el.querySelectorAll('tr').length), 4)
  const exportedComparison = page.waitForResponse(
    (r) => r.url().includes('/coverage/compare/report?') && r.url().includes('format=json'),
  )
  await button('Exportar comparação JSON')
  const comparedReport = JSON.parse((await downloadBytes(await exportedComparison)).toString())
  assert.equal(comparedReport.synthetic, true)
  assert.equal(comparedReport.comparison.before_id, firstId)
  assert.equal(comparedReport.comparison.after_id, secondId)
  assert.equal(comparedReport.summary.before.valid_tests, 3)
  assert.equal(comparedReport.summary.after.valid_tests, 3)
  assert.equal(comparedReport.summary.detected_rate_delta_percentage_points, 0)
  assert.ok(comparedReport.before.run.executions.some((e) => e.evidence.length))
  await exportPdf('Exportar comparação PDF', '/coverage/compare/report?', 'comparison-report')
  const exportedScope = page.waitForResponse(
    (r) => r.url().includes('/coverage/report?') && r.url().includes('format=json'),
  )
  await button('Exportar recorte JSON')
  const scopedReport = JSON.parse((await downloadBytes(await exportedScope)).toString())
  assert.equal(scopedReport.metrics.total_runs, 2)
  assert.equal(scopedReport.metrics.valid_tests, 6)
  assert.equal(scopedReport.metrics.members.length, 2)
  assert.match(scopedReport.integrity_sha256, /^[a-f0-9]{64}$/)
  await exportPdf('Exportar recorte PDF', '/coverage/report?', 'coverage-report')
  await screenshot('coverage')
  await page.select('select[aria-label="Release dos indicadores"]', 'legacy')
  await button('Aplicar recorte')
  await text('Versão não registrada no legado')
  await text('Sem denominador válido')
  await page.select('select[aria-label="Release dos indicadores"]', 'all')
  await page.$eval('input[aria-label="Solicitadas a partir de"]', (el) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(
      el,
      '2100-01-01T00:00:00',
    )
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await button('Aplicar recorte')
  await text('0 execuções no recorte')
  await page.$eval('input[aria-label="Solicitadas a partir de"]', (el) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '')
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await button('Aplicar recorte')
  await text('2 execuções no recorte')
  await navigate('overview')
  await text('8 testes concluídos')
  const coverage = await page.evaluate(async () => (await fetch('/api/v1/coverage')).json())
  assert.equal(coverage.valid_tests, 6)
  assert.equal(coverage.detected_percentage, 33.3)
  await screenshot('overview')
  const supportsPointerGlow = await page.evaluate(() =>
    matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)').matches,
  )
  await page.hover('.metric')
  if (supportsPointerGlow) {
    await page.waitForFunction(
      () =>
        document.querySelector('.metric')?.hasAttribute('data-glow-active') &&
        getComputedStyle(document.querySelector('.metric'), '::before').opacity === '1',
    )
    await screenshot('overview-hover', true)
  } else {
    assert.equal(await page.$eval('.metric', (element) => element.hasAttribute('data-glow-active')), false)
    await screenshot('overview-static', true)
  }
  await page.click('button[aria-label="Buscar página"]')
  await page.waitForSelector('dialog[open]')
  await page.waitForFunction(() =>
    document
      .querySelector('dialog[open]')
      .getAnimations()
      .every((animation) => animation.playState !== 'running'),
  )
  await screenshot('navigation-modal')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('dialog[open]'))
  await navigate('attack')
  await text('706 referências no estado selecionado')
  await screenshot('attack')
  await navigate('schedules')
  await text('Agendamentos')
  await button('Novo agendamento')
  const campaignValue = await page.$eval('dialog select', (el) => el.options[1].value)
  await page.select('dialog select', campaignValue)
  await page.evaluate(() => {
    const format = (ms) => {
      const d = new Date(ms)
      return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19)
    }
    const fields = [...document.querySelectorAll('dialog input')]
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    for (const [el, value] of [
      [fields[0], format(Date.now() + 15000)],
      [fields[1], format(Date.now() + 300000)],
      [fields[2], '60'],
      [fields[3], '2'],
    ]) {
      set.call(el, value)
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    }
  })
  await button('Criar plano', 'dialog button')
  await page.waitForFunction(() => !document.querySelector('dialog[open]'))
  await button('Revisar autorização recorrente')
  await page.click('dialog input[type="checkbox"]')
  await button('Autorizar plano Demo', 'dialog button')
  await page.waitForFunction(() => !document.querySelector('dialog[open]'))
  await text('Ver execução')
  await screenshot('schedules')
  await button('Ver execução', 'main a')
  await text('Execução e cleanup demonstrativos concluídos.')
  await text('Execução automática autorizada.')
  const scheduledId = await page.evaluate(() => location.hash.split('/')[1])
  const scheduledReport = await page.evaluate(
    async (id) => (await fetch('/api/v1/reports/' + id)).json(),
    scheduledId,
  )
  assert.equal(scheduledReport.synthetic, true)
  assert.equal(scheduledReport.run.state, 'COMPLETED')
  assert.equal(
    scheduledReport.run.approval.schedule_authorization_id,
    scheduledReport.run.schedule_occurrence.authorization_id,
  )
  assert.ok(scheduledReport.run.schedule_id)
  assert.equal(
    scheduledReport.run.schedule_plan.plan_hash,
    scheduledReport.run.schedule_authorization.plan_hash,
  )
  const automaticScheduleId = scheduledReport.run.schedule_id
  await navigate(`schedules/${automaticScheduleId}`)
  // The second approved occurrence is one real 60-second cadence after the first.
  // Keep normal UI polling and the production minimum cadence unchanged.
  await page.waitForFunction(
    () => {
      const rows = [...document.querySelectorAll('tr[data-auto-report-id]')]
      return rows.length === 2 && rows.every((row) => row.textContent.includes('Documento pronto'))
    },
    { timeout: 90000 },
  )
  await text('Limite encerrado')
  const automaticReports = await page.evaluate(
    async (id) => (await fetch(`/api/v1/schedules/${id}/reports`)).json(),
    automaticScheduleId,
  )
  assert.equal(automaticReports.total, 2)
  const automaticBaseline = automaticReports.items.find((item) => item.kind === 'BASELINE')
  const automaticComparison = automaticReports.items.find((item) => item.kind === 'COMPARISON')
  assert.ok(automaticBaseline && automaticComparison)
  assert.equal(automaticComparison.previous_run_id, scheduledId)
  assert.equal(automaticComparison.authorization_id, automaticBaseline.authorization_id)
  const automaticDocument = await page.evaluate(
    async ({ schedule, report }) =>
      (await fetch(`/api/v1/schedules/${schedule}/reports/${report}`)).json(),
    { schedule: automaticScheduleId, report: automaticComparison.id },
  )
  assert.equal(automaticDocument.comparison.comparable, true)
  assert.equal(automaticDocument.summary.detected_rate_delta_percentage_points, 0)
  assert.equal(automaticDocument.automation.occurrence_id, automaticComparison.occurrence_id)
  await screenshot('scheduled-reports')
  await exportPdf(
    'PDF',
    `/schedules/${automaticScheduleId}/reports/${automaticComparison.id}?`,
    'scheduled-comparison-report',
  )
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true,
    'Automatic report layout overflow',
  )
  await page.setViewport({ width: 1440, height: 1100, deviceScaleFactor: 1 })
  const sigma = `title: AEGIS demo planning review
id: 8b065c14-928c-4f6c-898c-aef9e9729028
status: experimental
description: Synthetic demonstration of planning metadata; not deployed
logsource:
  product: linux
  category: process_creation
detection:
  selection:
    CommandLine|contains: aegis-marker
  condition: selection
tags:
  - attack.t1059.004
level: informational
`
  async function importSigma(content) {
    await button('Importar regra Sigma')
    await page.type('dialog textarea', content)
    const saved = page.waitForResponse(
      (r) => r.url().endsWith('/api/v1/rules') && r.request().method() === 'POST',
    )
    await button('Validar e salvar', 'dialog button')
    assert.equal((await saved).status(), 201, 'Sigma import must succeed')
    await page.waitForFunction(() => !document.querySelector('dialog[open]'))
  }
  async function reviewLink() {
    await page.select('dialog form select', 'demo-shell')
    await page.type(
      'dialog form textarea',
      'Planejamento Demo: avaliar a fonte de criação de processos e o comportamento benigno de shell. Não comprova implantação nem detecção.',
    )
    await page.waitForFunction(() => {
      const checkbox = document.querySelector('dialog form input[type="checkbox"]')
      return checkbox && !checkbox.disabled
    })
    await page.$eval('dialog form input[type="checkbox"]', (el) =>
      el.scrollIntoView({ block: 'center' }),
    )
    await page.locator('dialog form input[type="checkbox"]').click()
    await page.waitForFunction(
      () => document.querySelector('dialog form input[type="checkbox"]')?.checked,
    )
    await button('Registrar revisão', 'dialog button')
    await page.waitForFunction(() => document.querySelector('dialog form textarea')?.value === '')
  }
  await navigate('rules')
  await importSigma(sigma)
  await button('Preparação de conversão')
  await text('Sem mapeamento')
  await text('Perfil candidato não executável')
  await text('dependency_unsatisfied')
  await page.click('dialog button[aria-label="Fechar"]')
  await button('Análise estática')
  await text('Nenhum achado nos checks executados')
  await text('Backend e pipeline não configurados')
  const firstAnalysisVersion = await page.$eval('dialog select', (el) => el.value)
  await page.click('dialog button[aria-label="Fechar"]')
  await button('Testes e revisões')
  await reviewLink()
  await text('Revisado para planejamento')
  await page.$eval('dialog[open]', (el) => {
    el.scrollTop = 0
  })
  await screenshot('rule-test-links')
  await page.click('dialog button[aria-label="Fechar"]')
  await navigate('campaigns')
  await button('Solicitar execução')
  await page.waitForFunction(() => location.hash.includes('executions/'))
  const reviewedId = await page.evaluate(() => location.hash.split('/')[1])
  await approveAndRun()
  const reviewedReport = await page.evaluate(
    async (id) => (await fetch('/api/v1/reports/' + id)).json(),
    reviewedId,
  )
  assert.equal(reviewedReport.run.scope.rule_test_links.length, 1)
  assert.equal(reviewedReport.run.scope.rule_test_links[0].rule_version, 1)
  await navigate('rules')
  await importSigma(
    sigma
      .replace('level: informational', 'level: low')
      .replace('  condition: selection', '  unused:\n    Image: /bin/sh\n  condition: selection'),
  )
  await button('Análise estática')
  await text('A seleção declarada não é referenciada pela condição.')
  await text('unused_selection')
  await page.$eval('dialog[open]', (el) => {
    el.scrollTop = 0
  })
  await screenshot('sigma-analysis')
  await page.select('dialog select', firstAnalysisVersion)
  await text('Nenhum achado nos checks executados')
  assert.equal(await page.$eval('dialog select', (el) => el.value), firstAnalysisVersion)
  await page.click('dialog button[aria-label="Fechar"]')
  await button('Testes e revisões')
  await text('Revisão necessária')
  await reviewLink()
  await button('Retirar vínculo', 'dialog button')
  await button('Confirmar retirada', 'dialog button')
  await text('Nenhum vínculo registrado')
  await page.click('dialog .toolbar input[type="checkbox"]')
  await text('Retirado')
  await page.click('dialog button[aria-label="Fechar"]')
  const historicalReport = await page.evaluate(
    async (id) => (await fetch('/api/v1/reports/' + id)).json(),
    reviewedId,
  )
  assert.deepEqual(
    historicalReport,
    reviewedReport,
    'Rule reviews must not rewrite historical reports',
  )
  await navigate('coverage')
  await selectComparisonPair(firstId, reviewedId)
  await button('Comparar execuções')
  await text('Equivalência não confirmada')
  await text('Versões do inventário Sigma · 1 alteração')
  await text('Associações entre regras e testes · 1 alteração')
  await screenshot('scope-comparison')
  await navigate('rules')
  await importSigma(await readFile('../../fixtures/sigma/aegis-marker-candidate.yml', 'utf8'))
  await text('AEGIS marker mapping candidate')
  await button('Preparação de conversão')
  await text('Campos declarados mapeados: Sim')
  await text('Perfil candidato não executável')
  await text('data.aegis.observation')
  await text('index_mapping_unverified')
  await page.$eval('dialog[open]', (el) => {
    el.scrollTop = 0
  })
  await screenshot('sigma-readiness')
  await button('Gerar prévia de campos')
  await text('Prévia de campos gerada')
  await text('A consulta usa um perfil de conversão separado')
  const mapping = await page.$$eval('dialog[open] pre', (nodes) =>
    nodes.map((node) => JSON.parse(node.textContent)),
  )
  assert.equal(mapping.length, 2)
  assert.deepEqual(mapping[0], {
    selection: { AegisSchema: 'aegis-json/1', AegisObservation: 'marker_file_read' },
    condition: 'selection',
  })
  assert.deepEqual(mapping[1], {
    selection: {
      'data.aegis.schema': 'aegis-json/1',
      'data.aegis.observation': 'marker_file_read',
    },
    condition: 'selection',
  })
  await page.$eval('dialog[open] section', (section) => section.scrollIntoView({ block: 'start' }))
  await screenshot('sigma-mapping')
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  assert.equal(
    await page.evaluate(() => {
      const dialog = document.querySelector('dialog[open]')
      return (
        document.documentElement.scrollWidth <= innerWidth + 1 &&
        dialog.getBoundingClientRect().width <= innerWidth
      )
    }),
    true,
    'Mapping preview dialog must fit a mobile viewport',
  )
  await page.setViewport({ width: 1440, height: 1100, deviceScaleFactor: 1 })
  await page.click('dialog button[aria-label="Fechar"]')
  const afterPreparation = await page.evaluate(
    async (id) => (await fetch('/api/v1/reports/' + id)).json(),
    reviewedId,
  )
  assert.deepEqual(
    afterPreparation,
    reviewedReport,
    'Preparation must not rewrite historical reports',
  )
  await button('Gerar consulta')
  await text('Consulta Sigma · AEGIS marker mapping candidate')
  const queryResponse = page.waitForResponse((r) => /\/versions\/[^/]+\/query\?/.test(r.url()))
  await button('Gerar consulta offline')
  const generated = await queryResponse
  assert.equal(generated.status(), 200)
  const queryArtifact = await generated.json()
  assert.equal(queryArtifact.status, 'converted')
  assert.equal(queryArtifact.contract.profile.id, 'aegis-marker-lucene/1')
  assert.equal(queryArtifact.contract.packages.pysigma, '1.5.1')
  assert.equal(
    queryArtifact.query_sha256,
    createHash('sha256').update(queryArtifact.query).digest('hex'),
  )
  assert.equal(queryArtifact.siem_queried, false)
  assert.equal(queryArtifact.deployment_performed, false)
  assert.equal(queryArtifact.index_mapping_verified, false)
  await text('Consulta gerada para revisão')
  assert.equal(await page.$eval('dialog pre', (el) => el.textContent), queryArtifact.query)
  // Observe the actual Blob while preserving the browser's real download action.
  await page.evaluate(() => {
    const original = URL.createObjectURL
    URL.createObjectURL = function (blob) {
      blob.text().then((value) => {
        globalThis.__sigmaDownloaded = value
      })
      return original.call(this, blob)
    }
  })
  await button('Baixar consulta e procedência')
  await page.waitForFunction(() => !!globalThis.__sigmaDownloaded)
  const downloaded = JSON.parse(await page.evaluate(() => globalThis.__sigmaDownloaded))
  assert.deepEqual(downloaded, queryArtifact)
  await page.bringToFront()
  await writeFile('../../.local/e2e/sigma-query.json', JSON.stringify(downloaded, null, 2))
  await screenshot('sigma-query')
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  assert.equal(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth + 1 &&
        document.querySelector('dialog').getBoundingClientRect().width <= innerWidth,
    ),
    true,
  )
  await page.setViewport({ width: 1440, height: 1100, deviceScaleFactor: 1 })
  await page.click('dialog button[aria-label="Fechar"]')
  assert.deepEqual(
    await page.evaluate(async (id) => (await fetch('/api/v1/reports/' + id)).json(), reviewedId),
    reviewedReport,
    'Query generation must preserve the historical report',
  )
  for (const [route, heading] of [
    ['tests', 'Biblioteca de testes'],
    ['reports', 'Relatórios'],
    ['labs', 'Laboratórios'],
    ['rules', 'Regras de detecção'],
    ['settings', 'Configurações'],
  ]) {
    await navigate(route)
    await text(heading)
  }
  await text('Desconectado')
  await screenshot('wazuh-preparation')
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  await navigate('overview')
  const unchangedAutomaticDocument = await page.evaluate(
    async ({ schedule, report }) =>
      (await fetch(`/api/v1/schedules/${schedule}/reports/${report}`)).json(),
    { schedule: automaticScheduleId, report: automaticComparison.id },
  )
  assert.deepEqual(
    unchangedAutomaticDocument,
    automaticDocument,
    'Later rule changes must not regenerate frozen automatic snapshots',
  )
  await text('20 testes concluídos')
  await assertViewport(page, 'Visão geral a 390px após as execuções')
  await screenshot('mobile')
  assert.deepEqual(errors, [], 'Browser errors')
  console.log(
    JSON.stringify({
      result: 'PASS',
      flow: 'login → offline Atomic metadata import and review without execution → catalog provenance → immutable catalog history → campaign → approval → worker → evidence → metrics → export → repeat → compare → approved schedule → two automatic runs → frozen baseline and comparison → automatic PDF → mobile report layout → Sigma static analysis → review → version change → historical analysis → retirement → historical scope comparison → frozen automatic snapshot unchanged → blocked backend diagnostics → candidate marker field mapping',
      runs: 5,
      tests: 20,
      browser: process.env.AEGIS_BROWSER ?? 'firefox',
      screenshots: screenshotCount,
      atomicMetadata: {
        imported: atomicEntries.total,
        reviewed: 1,
        executed: atomicAfter.runs.total - atomicBefore.runs.total,
        allowlistUnchanged: true,
      },
      pdfExports: pdfExportCount,
      automaticReports: 2,
      browserErrors: errors.length,
      accessibility: {
        viewports: [1440, 390],
        keyboard: [
          'login',
          'skip link',
          'quick navigation',
          'matrix',
          'dialog',
          'campaign form',
          'chart data',
          'mobile drawer',
          'table scroll',
        ],
        contrast,
      },
    }),
  )
} catch (error) {
  await page.screenshot({ path: '../../.local/e2e/failure.png', fullPage: true })
  throw error
} finally {
  await browser.close()
}
