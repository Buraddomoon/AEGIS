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
    await button(page, 'Sign in')
  }
  async function api(page, method, path, workspace, body) {
    return page.evaluate(async ({ method, path, workspace, body }) => {
      const csrf = document.cookie.split('; ').find((part) => part.startsWith('aegis_csrf='))
        ?.split('=')[1]
      const response = await fetch(`/api/v1${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrf || '',
          'X-Aegis-Request': 'browser',
          'X-Aegis-Workspace': workspace,
        },
        body: body ? JSON.stringify(body) : undefined,
      })
      return { status: response.status, data: await response.json().catch(() => null) }
    }, { method, path, workspace, body })
  }

  stage = 'default membership and legacy URL cleanup'
  await login(admin, 'administrator', `/?workspace=${other}#campaigns`)
  await has(admin, names[0])
  await absent(admin, names[1])
  assert.equal(await admin.evaluate(() => location.search), '')
  assert.equal(await admin.$('.workspace-picker'), null)
  await admin.screenshot({ path: join(output, 'default-membership.png') })

  stage = 'explicit API isolation'
  assert.equal((await api(admin, 'GET', `/executions/${runs[0]}`, other)).status, 404)
  assert.equal((await api(admin, 'GET', `/executions/${runs[1]}`, legacy)).status, 404)
  const exported = await api(admin, 'GET', `/reports/${runs[1]}?format=json`, other)
  assert.equal(exported.status, 200)
  assert.equal(exported.data.synthetic, true)
  assert.equal(exported.data.run.id, runs[1])

  stage = 'membership changes through API'
  const added = await api(admin, 'POST', '/workspace/members', other, {
    username: 'viewer', role: 'viewer', confirm: true,
  })
  assert.equal(added.status, 201)
  const primary = await api(admin, 'GET', '/workspace/members', legacy)
  assert.equal(primary.status, 200)
  const viewer = primary.data.items.find((item) => item.username === 'viewer')
  assert(viewer)
  assert.equal((await api(admin, 'DELETE', `/workspace/members/${viewer.id}`, legacy, { confirm: true })).status, 204)

  stage = 'only secondary membership opens directly'
  await login(member, 'viewer', '/#campaigns')
  await has(member, names[1])
  await absent(member, names[0])
  await absent(member, 'New campaign')
  assert.equal(await member.evaluate(() => location.search), '')
  assert.equal(await member.$('.workspace-picker, .workspace-mobile-name'), null)
  assert.equal((await api(member, 'GET', `/executions/${runs[0]}`, legacy)).status, 403)
  assert.equal((await api(member, 'GET', `/executions/${runs[1]}`, other)).status, 200)
  await member.screenshot({ path: join(output, 'other-membership-mobile.png') })

  stage = 'no memberships after API revocation'
  assert.equal((await api(admin, 'DELETE', `/workspace/members/${viewer.id}`, other, { confirm: true })).status, 204)
  await member.reload()
  await has(member, 'This account does not have access to the console yet.')
  await absent(member, names[1])
  assert.equal(await member.$('.sidebar, .workspace-picker'), null)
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
