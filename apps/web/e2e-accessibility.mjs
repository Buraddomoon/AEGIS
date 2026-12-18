import assert from 'node:assert/strict'

export async function focusIs(page, selector) {
  try {
    await page.waitForFunction(
      (selector) => document.activeElement?.matches(selector),
      { polling: 50, timeout: 3000 },
      selector,
    )
  } catch (cause) {
    const focus = await page.evaluate(() => ({
      tag: document.activeElement?.tagName,
      class: document.activeElement?.className,
      drawerOpen: document.querySelector('.sidebar')?.classList.contains('mobile-open'),
      documentFocused: document.hasFocus(),
    }))
    throw new Error(
      `Expected keyboard focus on ${selector}. Actual state: ${JSON.stringify(focus)}`,
      {
        cause,
      },
    )
  }
}

export async function tabTo(page, selector, backward = false) {
  if (backward) await page.keyboard.down('Shift')
  try {
    for (let step = 0; step < 45; step += 1) {
      if (await page.evaluate((selector) => document.activeElement?.matches(selector), selector)) {
        return
      }
      await page.keyboard.press('Tab')
    }
  } finally {
    if (backward) await page.keyboard.up('Shift')
  }
  throw new Error(`Keyboard could not reach ${selector}`)
}

export async function activate(page, selector) {
  await tabTo(page, selector)
  await page.keyboard.press('Enter')
}

export async function assertViewport(page, label) {
  const widths = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }))
  assert(widths.document <= widths.viewport, `${label}: horizontal document overflow`)
}

export async function desktopNavigation(page) {
  await focusIs(page, 'main')
  await tabTo(page, '.skip-link', true)
  await page.keyboard.press('Enter')
  await focusIs(page, 'main')
  await page.keyboard.down('Control')
  await page.keyboard.press('k')
  await page.keyboard.up('Control')
  await focusIs(page, 'dialog[open] input[type="search"]')
  await page.keyboard.press('Escape')
  await focusIs(page, 'main')
}

const accessibilityNames = {
  en: {
    technique: 'Search techniques', table: 'Table view', close: 'Close',
    matrix: 'ATT&CK matrix', oneTechnique: '1 matching technique', notEvaluated: 'Not evaluated',
    menu: 'Open menu', signOut: 'Sign out',
  },
  'pt-BR': {
    technique: 'Pesquisar técnica', table: 'Visualização em tabela', close: 'Fechar',
    matrix: 'Matriz ATT&CK', oneTechnique: '1 técnica', notEvaluated: 'Não avaliado',
    menu: 'Abrir menu', signOut: 'Sair',
  },
}

export async function matrixAndTable(page, language = 'pt-BR', expectUnevaluated = true) {
  const matrix = '.attack-matrix'
  const technique = `${matrix} .technique-cell`
  const names = accessibilityNames[language]
  const filter = `input[aria-label="${names.technique}"]`
  const tableView = `button[aria-label="${names.table}"]`
  const close = `dialog[open] button[aria-label="${names.close}"]`
  const scroller = `.table-scroll[aria-label="${names.matrix}"]`
  await tabTo(page, filter)
  assert.equal(
    await page.$eval('.search', (el) => getComputedStyle(el).outlineStyle),
    'solid',
    'The keyboard focus marker must be visible on the search control',
  )
  await page.keyboard.type('T1059.004')
  await page.waitForFunction(
    (expected) => document.querySelector('.matrix-description [role="status"]')
      ?.textContent.includes(expected),
    {},
    names.oneTechnique,
  )
  await page.waitForSelector(technique)
  const techniqueText = await page.$eval(technique, (element) => element.textContent)
  assert(techniqueText.includes('T1059.004'))
  if (expectUnevaluated) assert(techniqueText.includes(names.notEvaluated))
  await tabTo(page, technique)
  await page.keyboard.press('Enter')
  await focusIs(page, close)
  const title = await page.$eval(
    'dialog[open]',
    (el) => document.getElementById(el.getAttribute('aria-labelledby'))?.textContent,
  )
  assert(title?.includes('T1059.004'), 'The visible dialog title names the modal')
  await page.keyboard.press('Escape')
  await focusIs(page, technique)
  await tabTo(page, tableView, true)
  await page.keyboard.press('Enter')
  await page.waitForSelector(`${scroller} table`)
  await activate(page, 'table tbody button')
  await focusIs(page, close)
  await page.keyboard.press('Enter')
  await focusIs(page, 'table tbody button')
}

export async function mobileNavigation(page, language = 'pt-BR') {
  const names = accessibilityNames[language]
  const menu = `button.mobile-menu[aria-label="${names.menu}"]`
  const sidebar = '.sidebar[aria-modal="true"]'
  await assertViewport(page, 'Visão geral a 390px')
  await page.bringToFront()
  await page.waitForFunction(() => document.hasFocus())
  await tabTo(page, '.skip-link', true)
  await page.keyboard.press('Tab')
  await focusIs(page, menu)
  await page.keyboard.press('Enter')
  await focusIs(page, `${sidebar} .sidebar-close`)
  assert(await page.$eval('.main-shell', (el) => el.inert))
  await page.keyboard.down('Shift')
  await page.keyboard.press('Tab')
  await page.keyboard.up('Shift')
  await focusIs(page, `${sidebar} button[aria-label="${names.signOut}"]`)
  await page.keyboard.press('Escape')
  await focusIs(page, menu)
  await page.keyboard.press('Enter')
  await focusIs(page, `${sidebar} .sidebar-close`)
  await activate(page, `${sidebar} a[href="#attack"]`)
  await page.waitForFunction(() => location.hash === '#attack')
  await focusIs(page, 'main')
  await page.waitForSelector('.attack-matrix')
  await assertViewport(page, 'Matriz ATT&CK a 390px')
  await activate(page, `button[aria-label="${names.table}"]`)
  const scroller = `.table-scroll[aria-label="${names.matrix}"]`
  await tabTo(page, scroller)
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(
    (selector) => document.querySelector(selector).scrollLeft > 0,
    { timeout: 3000 },
    scroller,
  )
  await assertViewport(page, 'Tabela ATT&CK a 390px')
}

export async function verifyChartData(page, expectedRuns) {
  await page.waitForSelector('.chart-data summary')
  assert.equal(await page.$eval('.chart', (el) => el.getAttribute('aria-hidden')), 'true')
  assert.equal(await page.$('.chart [tabindex="0"]'), null)
  await activate(page, '.chart-data summary')
  await page.waitForSelector('.chart-data[open]')
  const rows = await page.$$eval('.chart-data tbody tr', (nodes) =>
    nodes.map((row) => Array.from(row.cells, (cell) => Number(cell.textContent))),
  )
  assert.equal(rows.length, expectedRuns)
  assert(rows.every(([run, detected, evaluated]) => run > 0 && evaluated >= detected))
  await assertViewport(page, 'Tabela de evolução a 390px')
}

export async function contrastInBrowser(page) {
  const ratios = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    const luminance = (color) => {
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      const [red, green, blue] = Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3))
        .map((value) => value / 255)
        .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue
    }
    const ratio = (first, second) => {
      const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a)
      return Number(((light + 0.05) / (dark + 0.05)).toFixed(2))
    }
    const input = getComputedStyle(document.querySelector('input[autocomplete="username"]'))
    const badge = document.createElement('span')
    document.body.append(badge)
    const states = ['DETECTED', 'OBSERVED_NOT_ALERTED', 'NO_TELEMETRY', 'INCONCLUSIVE', 'FAILED']
    const text = states.map((state) => {
      badge.className = `badge status-${state}`
      const { color, backgroundColor } = getComputedStyle(badge)
      return ratio(color, backgroundColor)
    })
    badge.remove()
    return {
      inputBorder: ratio(input.borderTopColor, input.backgroundColor),
      minimumStatusText: Math.min(...text),
    }
  })
  assert(ratios.inputBorder >= 3, JSON.stringify(ratios))
  assert(ratios.minimumStatusText >= 4.5, JSON.stringify(ratios))
  return ratios
}
