// Local destructive-fault assay. It creates and addresses only disposable resources.
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import puppeteer from 'puppeteer-core'

const app = process.argv[2]
if (!app || process.argv.length !== 3)
  throw new Error('Usage: node apps/web/operational-diagnostics-assay.mjs <local-image-id>')

const execDocker = promisify(execFile)
const prefix = `aegis30-${randomUUID().slice(0, 8)}`
const containers = []
const volumes = new Set()
const networks = []
const evidence = { profile: 'disposable-demo-operations/1', synthetic: true, stages: [] }
let stage = 'setup'
let browser
let outputCreated = false

function docker(args, options = {}) {
  try {
    return execFileSync('docker', args, {
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: 60_000,
      ...options,
    }).trim()
  } catch {
    throw new Error(`Docker ${args[0]} failed at ${stage}`)
  }
}

function container(role, image, options, command, env = {}) {
  const args = ['create', '--pull=never', '--name', `${prefix}-${role}`, '--network', networks[0]]
  for (const name of Object.keys(env)) args.push('--env', name)
  const id = docker([...args, ...options, image, ...command], {
    env: { ...process.env, ...env },
  })
  assert.match(id, /^[a-f0-9]{64}$/)
  containers.push(id)
  const names = docker([
    'inspect',
    '--format',
    '{{range .Mounts}}{{if eq .Type "volume"}}{{println .Name}}{{end}}{{end}}',
    id,
  ])
  if (names) for (const name of names.split('\n')) volumes.add(name)
  return id
}

async function until(check, accept, label, timeout = 20_000) {
  const end = performance.now() + timeout
  do {
    const value = await check()
    if (accept(value)) return value
    await delay(250)
  } while (performance.now() < end)
  throw new Error(`Timed out: ${label}`)
}

function secret() {
  return randomUUID().replaceAll('-', '')
}

async function loopbackPort() {
  const server = createServer()
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const port = server.address().port
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  )
  return port
}

const pgPassword = secret()
const runtimePassword = secret()
const redisPassword = secret()
const username = 'ops-review'
const password = secret()
const diagnostics = '/operations/diagnostics'
const requestId = /^[0-9a-f-]{36}$/
const ready = '/health/ready'
const output = fileURLToPath(new URL(`../../.local/${prefix}/`, import.meta.url))
const sandbox = [
  '--read-only',
  '--tmpfs',
  '/tmp',
  '--cap-drop=ALL',
  '--security-opt=no-new-privileges',
]

try {
  const appId = docker(['image', 'inspect', '--format', '{{.Id}}', app])
  const pgImage = docker(['image', 'inspect', '--format', '{{.Id}}', 'postgres:17-alpine'])
  const redisImage = docker(['image', 'inspect', '--format', '{{.Id}}', 'redis:8-alpine'])
  for (const id of [appId, pgImage, redisImage]) assert.match(id, /^sha256:[a-f0-9]{64}$/)
  evidence.images = { app: appId, postgres: pgImage, redis: redisImage }
  await mkdir(output, { recursive: true, mode: 0o700 })
  outputCreated = true
  networks.push(docker(['network', 'create', '--label', 'org.aegis.assay=observability', prefix]))
  const port = await loopbackPort()
  const origin = `http://127.0.0.1:${port}`
  const runtime = {
    DATABASE_URL: `postgresql+psycopg://aegis_app:${runtimePassword}@db:5432/aegis30?connect_timeout=3`,
    REDIS_URL: `redis://:${redisPassword}@redis:6379/0`,
    PUBLIC_ORIGIN: origin,
    DEMO_STEP_SECONDS: '4',
  }
  const db = container('db', pgImage, ['--network-alias', 'db', '--memory', '384m'], [], {
    POSTGRES_USER: 'aegis30',
    POSTGRES_DB: 'aegis30',
    POSTGRES_PASSWORD: pgPassword,
  })
  const redis = container(
    'redis',
    redisImage,
    ['--network-alias', 'redis', '--memory', '128m', '--tmpfs', '/data'],
    [
      '/bin/sh',
      '-c',
      'exec redis-server --save "" --appendonly no --requirepass "$REDIS_PASSWORD"',
    ],
    { REDIS_PASSWORD: redisPassword },
  )
  docker(['start', db, redis])
  await until(
    () => {
      try {
        return docker([
          'exec',
          db,
          'pg_isready',
          '-h',
          '127.0.0.1',
          '-U',
          'aegis30',
          '-d',
          'aegis30',
        ])
      } catch {
        return ''
      }
    },
    (result) => result.endsWith('accepting connections'),
    'PostgreSQL bootstrap',
    30_000,
  )

  const seedAdmin = [
    'import json,sys',
    'from aegis.db import session_factory',
    'from aegis.models import User',
    'from aegis.security import hasher',
    'user,password=json.load(sys.stdin)',
    'with session_factory()() as db:',
    '    db.add(User(username=user,password_hash=hasher.hash(password),role="administrator"))',
    '    db.commit()',
  ].join('\n')
  const init = container(
    'init',
    appId,
    ['-i', ...sandbox, '--memory', '384m'],
    [
      '/bin/sh',
      '-c',
      'alembic upgrade head && python -m aegis.cli seed && python -m aegis.cli grant-runtime && python -c "$1"',
      'bootstrap',
      seedAdmin,
    ],
    {
      ...runtime,
      DATABASE_URL: `postgresql+psycopg://aegis30:${pgPassword}@db:5432/aegis30?connect_timeout=3`,
      APP_DB_PASSWORD: runtimePassword,
    },
  )
  docker(['start', '-ai', init], { input: JSON.stringify([username, password]) })
  assert.equal(docker(['inspect', '--format', '{{.State.ExitCode}}', init]), '0')
  const api = container(
    'api',
    appId,
    [...sandbox, '--memory', '512m', '--publish', `127.0.0.1:${port}:8080`],
    [],
    runtime,
  )
  const workerCommand = ['python', '-m', 'aegis.worker']
  const workerOptions = [...sandbox, '--memory', '256m']
  const workerA = container('worker-a', appId, workerOptions, workerCommand, runtime)
  const workerB = container('worker-b', appId, workerOptions, workerCommand, runtime)
  docker(['start', api, workerA])
  await until(
    async () => {
      try {
        return (await fetch(origin + '/api/v1' + ready, { signal: AbortSignal.timeout(3000) }))
          .status
      } catch {
        return 0
      }
    },
    (status) => status === 200,
    'API readiness',
  )

  browser = await puppeteer.launch({
    browser: 'firefox',
    executablePath: process.env.AEGIS_BROWSER_PATH ?? '/usr/bin/firefox',
    headless: true,
  })
  const page = await browser.newPage()
  const pageErrors = []
  page.on('pageerror', () => pageErrors.push('pageerror'))
  page.setDefaultTimeout(20_000)
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 })
  await page.goto(origin + '/#operations', { waitUntil: 'networkidle0' })
  await page.waitForSelector('input[autocomplete="username"]')
  await page.type('input[autocomplete="username"]', username)
  await page.type('input[autocomplete="current-password"]', password)
  await page.click('form button[type="submit"]')

  async function shown(message) {
    try {
      await page.waitForFunction(
        (value) => document.querySelector('main')?.textContent.includes(value),
        {},
        message,
      )
    } catch {
      throw new Error(`Browser did not show: ${message}`)
    }
  }
  async function request(route, method = 'GET', payload) {
    return page.evaluate(
      async (endpoint, verb, body) => {
        const csrf = document.cookie.match(/(?:^|;\s*)aegis_csrf=([^;]+)/)?.[1] ?? ''
        const before = performance.now()
        const response = await fetch('/api/v1' + endpoint, {
          method: verb,
          signal: AbortSignal.timeout(7000),
          headers: {
            'Content-Type': 'application/json',
            'X-Aegis-Request': 'browser',
            'X-CSRF-Token': csrf,
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
        return {
          status: response.status,
          id: response.headers.get('X-Request-ID'),
          payload: await response.text(),
          ms: Math.round(performance.now() - before),
        }
      },
      route,
      method,
      payload,
    )
  }
  async function expected(route, status = 200, method, payload) {
    const response = await request(route, method, payload)
    assert.equal(response.status, status, route)
    return JSON.parse(response.payload)
  }
  async function refresh(message) {
    await page.locator('main .page-heading button').click()
    await shown(message)
  }
  await shown('Heartbeat recente')
  await shown('Nenhum problema por execução na amostra')

  const labs = await expected('/labs')
  const lab = labs.items.find((item) => item.kind === 'demo')
  assert(lab)
  const campaign = await expected('/campaigns', 201, 'POST', {
    laboratory_id: lab.id,
    name: 'Ensaio operacional descartável',
    objective: 'Verificar a recuperação da fila sintética em containers próprios.',
    test_ids: ['demo-shell', 'demo-powershell', 'demo-process-discovery', 'demo-file-marker'],
  })
  async function enqueue() {
    const run = await expected(`/campaigns/${campaign.id}/runs`, 201, 'POST', {
      idempotency_key: randomUUID(),
    })
    await expected(`/executions/${run.id}/approve`, 200, 'POST', {
      confirm_scope_hash: run.scope_hash,
      max_duration_seconds: 120,
    })
    await expected(`/executions/${run.id}/start`, 200, 'POST', { confirm: true })
    return run.id
  }

  stage = 'worker killed and durable queue'
  docker(['kill', '--signal', 'KILL', workerA])
  const queuedAt = performance.now()
  const runId = await enqueue()
  const stalled = await until(
    () => expected(diagnostics),
    (data) =>
      data.worker.status === 'missing' && data.findings.some((item) => item.code === 'queue_wait'),
    'heartbeat expiry / queue waiting threshold',
    38_000,
  )
  assert.equal(stalled.queue.count, 1)
  assert.ok(stalled.queue.oldest_seconds >= 30)
  assert.equal(stalled.findings[0].run_id, runId)
  assert.equal((await expected(`/executions/${runId}`)).state, 'QUEUED')
  await refresh('Heartbeat ausente')
  await shown('Espera prolongada na fila')
  await page.screenshot({ path: path.join(output, 'fila-1440.png'), fullPage: true })
  evidence.stages.push({
    stage,
    heartbeat: stalled.worker.status,
    queue_age_s: stalled.queue.oldest_seconds,
    observed_after_ms: Math.round(performance.now() - queuedAt),
  })

  stage = 'concurrent workers and readers'
  await Promise.all(
    [workerA, workerB].map((id) => execDocker('docker', ['start', id], { timeout: 15_000 })),
  )
  const parallel = await Promise.all(Array.from({ length: 8 }, () => request(diagnostics)))
  for (const response of parallel) {
    assert.equal(response.status, 200)
    assert.match(response.id, requestId)
    assert.equal(JSON.parse(response.payload).request_id, response.id)
  }
  assert.equal(new Set(parallel.map((item) => item.id)).size, 8)
  const completed = await until(
    () => expected(`/executions/${runId}`),
    (run) => run.state === 'COMPLETED',
    'synthetic run',
    32_000,
  )
  assert.equal(completed.executions.length, 4)
  assert(completed.executions.every((item) => item.synthetic && item.result?.synthetic))
  assert.equal(
    completed.steps.filter((step) => !step.execution_id && step.state === 'PREPARING').length,
    1,
  )
  const before = await request(`/reports/${runId}`)
  assert.equal(before.status, 200)
  await refresh('Disponibilidade limitada da coleta')
  assert.equal((await expected(diagnostics)).recent_collections.count, 1)
  evidence.stages.push({
    stage,
    responses: parallel.length,
    max_response_ms: Math.max(...parallel.map((item) => item.ms)),
    claims: 1,
    synthetic_tests: completed.executions.length,
  })

  stage = 'cleanup fault and heartbeat while busy'
  docker(['stop', '--time', '2', workerA, workerB])
  const cleanupRun = await enqueue()
  const faultWorker = container(
    'worker-fault',
    appId,
    workerOptions,
    [
      'python',
      '-c',
      [
        'import time',
        'from aegis.worker import DemoExecutionAdapter, main',
        'execute = DemoExecutionAdapter.execute',
        'def slow_execute(self, context):',
        '    time.sleep(2)',
        '    return execute(self, context)',
        'def fail(self, context):',
        '    raise RuntimeError("aegis30-private-exception-text")',
        'DemoExecutionAdapter.execute = slow_execute',
        'DemoExecutionAdapter.cleanup = fail',
        'main()',
      ].join('\n'),
    ],
    runtime,
  )
  docker(['start', faultWorker])
  const active = await until(
    () => expected(`/executions/${cleanupRun}`),
    (run) => Boolean(run.started_at),
    'fault fixture claimed',
  )
  await delay(15_300)
  const heartbeat = await expected(diagnostics)
  const phase = await expected(`/executions/${cleanupRun}`)
  assert.equal(heartbeat.worker.status, 'recent')
  assert.ok(Date.now() - Date.parse(active.started_at) >= 15_000)
  assert.ok(['RUNNING', 'COLLECTING', 'VALIDATING', 'CLEANING_UP'].includes(phase.state))
  const failed = await until(
    () => expected(`/executions/${cleanupRun}`),
    (run) => run.state === 'CLEANUP_FAILED',
    'retained synthetic cleanup fault',
  )
  assert.equal(failed.synthetic, true)
  await refresh('Limpeza falhou · reserva retida')
  assert.equal(
    (await expected('/labs')).items.find((item) => item.id === lab.id).active_run_id,
    cleanupRun,
  )
  assert.equal(
    await page.evaluate(() =>
      [...document.querySelectorAll('main button')].some((button) =>
        /liberar|recuperar/i.test(button.textContent),
      ),
    ),
    false,
  )
  evidence.stages.push({
    stage,
    heartbeat: heartbeat.worker.status,
    phase_after_15s: phase.state,
    cleanups_retained: 1,
  })

  stage = 'Redis interruption and recovery'
  docker(['stop', '--time', '2', redis])
  const redisDown = await request(diagnostics)
  assert.equal(redisDown.status, 200)
  assert.equal(JSON.parse(redisDown.payload).worker.status, 'redis_unavailable')
  assert.equal(JSON.parse(redisDown.payload).cleanup.count, 1)
  await expected(ready, 503)
  await refresh('Redis indisponível')
  docker(['start', redis])
  await until(
    () => expected(diagnostics),
    (data) => data.worker.status === 'recent',
    'Redis recovered',
  )
  evidence.stages.push({
    stage,
    diagnostics_http: redisDown.status,
    response_ms: redisDown.ms,
    readiness_http: 503,
  })

  stage = 'PostgreSQL interruption and recovery'
  docker(['stop', '--time', '3', db])
  const dbDown = await request(diagnostics)
  assert.equal(dbDown.status, 503)
  assert.match(dbDown.id, requestId)
  assert.equal(JSON.parse(dbDown.payload).error.request_id, dbDown.id)
  assert.equal(Object.keys(JSON.parse(dbDown.payload)).join(), 'error')
  await expected(ready, 503)
  await expected('/health/live')
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  await refresh('Diagnóstico indisponível')
  await page.screenshot({ path: path.join(output, 'banco-390.png'), fullPage: true })
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true,
  )
  docker(['start', db])
  await until(
    () => request(ready),
    (response) => response.status === 200,
    'PostgreSQL recovered',
  )
  await refresh('Limpeza falhou · reserva retida')
  const after = await request(`/reports/${runId}`)
  assert.equal(after.status, 200)
  assert.equal(before.payload === after.payload, true)
  assert.equal(
    (await expected('/labs')).items.find((item) => item.id === lab.id).active_run_id,
    cleanupRun,
  )
  // Docker logs can place application stderr outside stdout. Read both channels.
  const captured = await execDocker('docker', ['logs', api], { timeout: 5_000 })
  const faultLogs = await execDocker('docker', ['logs', faultWorker], { timeout: 5_000 })
  const appLogs = captured.stdout + captured.stderr + faultLogs.stdout + faultLogs.stderr
  assert.ok(appLogs.includes(dbDown.id))
  for (const value of [
    pgPassword,
    runtimePassword,
    redisPassword,
    password,
    'aegis30-private-exception-text',
  ])
    assert.equal(appLogs.includes(value), false)
  assert.equal(pageErrors.length, 0)
  evidence.stages.push({
    stage,
    diagnostics_http: dbDown.status,
    response_ms: dbDown.ms,
    readiness_http: 503,
    correlated_request: true,
    report_sha256: createHash('sha256').update(after.payload).digest('hex'),
    js_errors: pageErrors.length,
    viewports: [1440, 390],
  })
} catch (error) {
  const sensitive = [pgPassword, runtimePassword, redisPassword, password]
  const check = sensitive
    .reduce((message, value) => message.replaceAll(value, '[redacted]'), error.message)
    .split('\n')[0]
    .slice(0, 120)
  evidence.failure = { stage, error: error.name, check }
  console.error(JSON.stringify(evidence.failure))
  process.exitCode = 1
} finally {
  stage = 'cleanup'
  if (browser)
    await browser.close().catch(() => {
      process.exitCode = 1
    })
  let failures = 0
  for (const id of containers.reverse()) {
    try {
      docker(['rm', '-fv', id])
    } catch {
      failures += 1
    }
  }
  for (const id of networks.reverse()) {
    try {
      docker(['network', 'rm', id])
    } catch {
      failures += 1
    }
  }
  const retained = docker(['volume', 'ls', '-q'])
    .split('\n')
    .filter((name) => volumes.has(name))
  evidence.cleanup = { failures, volumes_remaining: retained.length }
  if (failures || retained.length) process.exitCode = 1
  const result = JSON.stringify(evidence, null, 2) + '\n'
  if (outputCreated) await writeFile(path.join(output, 'resultado.json'), result, { mode: 0o600 })
  process.stdout.write(result)
}
