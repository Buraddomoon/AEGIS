import assert from 'node:assert/strict'
import { join } from 'node:path'
import puppeteer from 'puppeteer-core'

let input = ''
for await (const chunk of process.stdin) input += chunk
const { origin, password, legacy, other, names, runs, output } = JSON.parse(input)
const chromium = process.env.AEGIS_WORKSPACE_CHROMIUM || '/usr/bin/chromium'
const browser = await puppeteer.launch({
  browser: 'chrome',
  executablePath: chromium,
  headless: true,
  timeout: 15000,
})
const pageErrors = []
let stage = 'browser setup'
let admin
const deadline = setTimeout(() => {
  console.error(JSON.stringify({ stage, pageErrors, error: 'Browser deadline exceeded' }))
  browser.process()?.kill()
  process.exit(1)
}, 65000)
try {
  async function newPage(context, width = 1440) {
    const page = await context.newPage()
    page.on('pageerror', (error) => pageErrors.push(error.message))
    page.setDefaultTimeout(12000)
    await page.setViewport({ width, height: 900 })
    return page
  }
  admin = await newPage(browser.defaultBrowserContext())
  const memberContext = await browser.createBrowserContext()
  const member = await newPage(memberContext, 390)
  const has = (page, value) =>
    page.waitForFunction((text) => document.body.innerText.includes(text), {}, value)
  const absent = (page, value) =>
    page.waitForFunction((text) => !document.body.innerText.includes(text), {}, value)
  async function button(page, name) {
    await page.waitForFunction(
      (text) =>
        [...document.querySelectorAll('button')].some(
          (item) => !item.disabled && item.textContent.trim() === text,
        ),
      {},
      name,
    )
    const handle = await page.evaluateHandle(
      (text) =>
        [...document.querySelectorAll('button')].find(
          (item) => !item.disabled && item.textContent.trim() === text,
        ),
      name,
    )
    const element = handle.asElement()
    if (!element) throw new Error('Button disappeared')
    await element.click()
    await handle.dispose()
  }
  async function login(page, username, target) {
    const response = await page.goto(origin + target)
    assert.equal(response.status(), 200)
    await page.waitForSelector('input[autocomplete="username"]')
    await page.type('input[autocomplete="username"]', username)
    await page.type('input[autocomplete="current-password"]', password)
    await button(page, 'Entrar no workspace')
  }
  const picker = '.workspace-picker select'
  async function switchTo(page, value) {
    await page.waitForSelector(picker)
    await Promise.all([page.waitForNavigation(), page.select(picker, value)])
    await page.waitForFunction(
      (value) => document.querySelector('.workspace-picker select')?.value === value,
      {},
      value,
    )
  }

  stage = 'administrator login'
  await login(admin, 'administrator', '/#campaigns')
  await has(admin, names[0])
  await absent(admin, names[1])
  assert.equal(await admin.$eval(picker, (item) => item.value), legacy)
  stage = 'workspace switch'
  await switchTo(admin, other)
  await admin.goto(`${origin}/?workspace=${other}#campaigns`)
  await has(admin, names[1])
  await absent(admin, names[0])
  await admin.screenshot({ path: join(output, 'second-workspace.png') })
  stage = 'cross-workspace execution'
  const denied = admin.waitForResponse(
    (response) =>
      response.url().endsWith('/api/v1/executions/' + runs[0]) && response.status() === 404,
  )
  await admin.goto(`${origin}/?workspace=${other}#executions/${runs[0]}`)
  await denied
  await absent(admin, names[0])
  stage = 'selected execution and export'
  await admin.goto(`${origin}/?workspace=${other}#executions/${runs[1]}`)
  await has(admin, names[1])
  const exported = await admin.evaluate(
    async (run, workspace) => {
      const response = await fetch(`/api/v1/reports/${run}?format=json`, {
        headers: { 'X-Aegis-Workspace': workspace },
      })
      return { status: response.status, document: await response.json() }
    },
    runs[1],
    other,
  )
  assert.equal(exported.status, 200)
  assert.equal(exported.document.synthetic, true)
  assert.equal(exported.document.run.id, runs[1])

  stage = 'membership changes'
  await admin.goto(`${origin}/?workspace=${other}#settings`)
  await has(admin, 'Membros do workspace')
  await button(admin, 'Adicionar membro')
  await admin.waitForSelector('dialog[open] input')
  await admin.type('dialog[open] input', 'viewer')
  await admin.select('dialog select', 'operator')
  await button(admin, 'Salvar membro')
  await has(admin, 'Alterar papel de viewer')
  await button(admin, 'Alterar papel de viewer')
  await admin.select('dialog select', 'viewer')
  await button(admin, 'Salvar membro')
  await admin.waitForFunction(() => !document.querySelector('dialog[open]'))

  stage = 'viewer login'
  await login(member, 'viewer', `/?workspace=${other}#campaigns`)
  await has(member, names[1])
  await absent(member, names[0])
  await absent(member, 'Nova campanha')
  await member.waitForSelector('.workspace-mobile-name', { visible: true })
  assert.match(
    await member.$eval('.workspace-mobile-name', (element) => element.textContent),
    /Segundo laboratório sintético/,
  )
  await member.screenshot({ path: join(output, 'viewer-mobile.png') })
  stage = 'membership revocation'
  await button(admin, 'Remover viewer')
  await button(admin, 'Confirmar remoção')
  await absent(admin, 'Alterar papel de viewer')
  await member.reload()
  await has(member, 'Acesso ao workspace indisponível')
  await absent(member, names[1])
  await memberContext.close()
  assert.deepEqual(pageErrors, [])
  console.log(
    JSON.stringify({
      browser: 'Chromium',
      status: 'VERIFIED',
      pageErrors,
      workspaces: 2,
      syntheticRuns: 2,
    }),
  )
} catch (error) {
  const heading = await admin?.evaluate(() => document.querySelector('h1')?.textContent)
  console.error(JSON.stringify({ stage, heading, pageErrors }))
  throw error
} finally {
  clearTimeout(deadline)
  await browser.close()
}
