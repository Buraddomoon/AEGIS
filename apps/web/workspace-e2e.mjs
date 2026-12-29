// Localized UI acceptance against a disposable Demo. Credentials arrive on stdin.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import puppeteer from 'puppeteer-core'
import {
  assertViewport,
  contrastInBrowser,
  desktopNavigation,
  matrixAndTable,
  mobileNavigation,
  tabTo,
} from './e2e-accessibility.mjs'

let input = ''
for await (const chunk of process.stdin) input += chunk
const { username, password, origin } = JSON.parse(input)
assert(['localhost', '127.0.0.1'].includes(new URL(origin).hostname))
const output = process.env.AEGIS_UI_SCREENSHOTS ?? '../../.local/frontend-preview/workspace'
const engine = process.env.AEGIS_BROWSER ?? 'firefox'
await mkdir(output, { recursive: true })
const browser = await puppeteer.launch({
  browser: engine,
  executablePath: process.env.AEGIS_BROWSER_PATH ?? '/usr/bin/firefox',
  headless: true,
})
const errors = []
const screenshots = []
const routes = [
  'overview',
  'attack',
  'tests',
  'campaigns',
  'executions',
  'schedules',
  'operations',
  'coverage',
  'rules',
  'reports',
  'labs',
  'settings',
]
const labels = {
  en: { login: 'Welcome to ÆGIS', overview: 'Overview', find: 'Find a page' },
  'pt-BR': { login: 'Bem-vindo ao ÆGIS', overview: 'Visão geral', find: 'Buscar página' },
  'zh-CN': { login: '欢迎使用 ÆGIS', overview: '概览', find: '查找页面' },
  ru: { login: 'Добро пожаловать в ÆGIS', overview: 'Обзор', find: 'Найти страницу' },
}
const selector = '.language-selector select'
try {
  const page = await browser.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(12000)

  async function capture(name) {
    const file = `${engine}-${name}.png`
    await page.screenshot({ path: join(output, file) })
    screenshots.push(file)
  }

  async function setViewport(width) {
    await page.setViewport({ width, height: width === 1440 ? 1000 : 844, deviceScaleFactor: 1 })
  }

  async function language(locale) {
    await page.waitForSelector(selector, { visible: true })
    await page.select(selector, locale)
    await page.waitForFunction((id) => document.documentElement.lang === id, {}, locale)
    assert.equal(await page.$eval(selector, (element) => element.value), locale)
  }

  async function visit(route) {
    await page.evaluate((target) => {
      location.hash = target
    }, route)
    await page.waitForFunction(
      (target) =>
        document.querySelector('.nav-item[aria-current="page"]')?.getAttribute('href') ===
        `#${target}`,
      {},
      route,
    )
    await page.waitForFunction(() => !document.querySelector('main .loading'))
  }

  await setViewport(1440)
  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.login-card')
  assert.equal(await page.title(), 'ÆGIS')
  assert.equal(await page.$eval('html', (element) => element.lang), 'en')
  assert.equal(
    await page.$eval('.login-card h2', (element) => element.textContent),
    labels.en.login,
  )
  assert.equal(await page.$('.login-card [role="status"]'), null)
  assert.deepEqual(
    await page.$$eval(`${selector} option`, (items) => items.map((item) => item.label)),
    ['English', 'Português', '中文', 'Русский'],
  )
  await contrastInBrowser(page)
  await tabTo(page, selector)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.documentElement.lang === 'pt-BR')

  if (engine === 'chrome') {
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
    await page.waitForFunction(() => !document.querySelector('.login-plasma[data-running]'))
  }
  for (const locale of Object.keys(labels)) {
    await language(locale)
    assert.equal(
      await page.$eval('.login-card h2', (element) => element.textContent),
      labels[locale].login,
    )
    for (const width of [1440, 768, 390]) {
      await setViewport(width)
      await assertViewport(page, `${locale} login at ${width}`)
      assert.equal(await page.$('.login-header .brand, .login-page footer'), null)
      assert(await page.$('.login-brand > h1 + .product-expansion + .defense-visual'))
      assert.equal(await page.$('.login-access > .login-card + *'), null)
      assert(await page.$('.login-brand .defense-core'))
      assert.equal((await page.$$('.defense-orbit')).length, 2)
      assert.equal((await page.$$('.orbit-node')).length, 3)
      assert.equal(
        await page.$eval('.product-expansion', (element) => element.textContent),
        'Automated Evaluation and Grading of Infrastructure Security',
      )
      assert.equal(await page.$('.sidebar-note'), null)
      if (width !== 768) await capture(`${locale}-login-${width}`)
    }
  }

  await language('en')
  await setViewport(1440)
  await page.type('input[autocomplete="username"]', username)
  await page.type('input[autocomplete="current-password"]', password)
  await page.click('button[aria-label="Show password"]')
  assert.equal(await page.$eval('#login-password', (element) => element.type), 'text')
  await page.click('button[aria-label="Hide password"]')
  await page.click('button[type="submit"]')
  await page.waitForSelector('.stats-grid')
  await desktopNavigation(page)
  await visit('attack')
  await matrixAndTable(page, 'en', false)
  await visit('overview')
  await setViewport(390)
  await mobileNavigation(page, 'en')
  await setViewport(1440)

  const identity = () =>
    page.evaluate(async () => {
      const response = await fetch('/api/v1/auth/me')
      return response.ok ? (await response.json()).id : null
    })
  const userId = await identity()
  assert(userId)

  for (const width of [1440, 768, 390]) {
    await setViewport(width)
    for (const locale of Object.keys(labels)) {
      await language(locale)
      await visit('overview')
      assert.equal(
        await page.$eval('main h1', (element) => element.textContent),
        labels[locale].overview,
      )
      await page.click(`button[aria-label="${labels[locale].find}"]`)
      await page.waitForSelector('dialog[open]')
      if (width !== 768 && locale === 'en') await capture(`${locale}-quick-nav-${width}`)
      await page.keyboard.press('Escape')
      await page.waitForSelector('dialog[open]', { hidden: true })
      for (const route of routes) {
        await visit(route)
        await assertViewport(page, `${locale} ${route} at ${width}`)
        assert.equal(await page.title(), 'ÆGIS')
        assert.equal(await page.$eval('.version-dock', (element) => element.textContent), 'v1.0.0')
        assert(
          await page.evaluate(() => {
            const shell = document.querySelector('.main-shell').getBoundingClientRect()
            const dock = document.querySelector('.version-dock').getBoundingClientRect()
            return shell.bottom <= dock.top
          }),
          'The version strip must not overlap the scroll area',
        )
        await page.$eval(selector, (element) => {
          const rect = element.getBoundingClientRect()
          if (rect.left < 0 || rect.right > innerWidth || rect.width === 0) {
            throw new Error('Language selector is offscreen')
          }
        })
        assert.equal(await page.$('.workspace-picker, .sidebar-note'), null)
        if (
          (width !== 768 &&
            ['overview', 'attack', 'coverage', 'executions', 'settings'].includes(route)) ||
          (width === 768 && locale === 'pt-BR' && route === 'overview')
        ) {
          await capture(`${locale}-${route}-${width}`)
        }
      }
    }
  }

  await language('pt-BR')
  await setViewport(390)
  await visit('overview')
  await mobileNavigation(page)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.topbar')
  assert.equal(await page.$eval('html', (element) => element.lang), 'pt-BR')
  assert.equal(await identity(), userId)
  await setViewport(1440)
  await page.click('button[aria-label="Abrir menu"]')
  await page.waitForFunction(
    () => document.querySelector('.sidebar.mobile-open')?.getBoundingClientRect().left >= 0,
    { polling: 100 },
  )
  await page.click('button[aria-label="Sair"]')
  await page.waitForSelector('.login-card')
  assert.equal(
    await page.$eval('.login-card h2', (element) => element.textContent),
    labels['pt-BR'].login,
  )
  await page.type('input[autocomplete="username"]', username)
  await page.type('input[autocomplete="current-password"]', password)
  await page.click('button[type="submit"]')
  await page.waitForSelector('.topbar')
  assert.equal(await identity(), userId)
  assert.deepEqual(errors, [])

  const result = {
    browser: engine,
    locales: Object.keys(labels),
    widths: [1440, 768, 390],
    routes: routes.length,
    screenshots,
    browserErrors: errors,
  }
  await writeFile(join(output, `${engine}-result.json`), JSON.stringify(result, null, 2))
  console.log(JSON.stringify(result))
} finally {
  await browser.close()
}
