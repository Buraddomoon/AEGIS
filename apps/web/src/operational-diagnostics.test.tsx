import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { LEGACY_WORKSPACE } from './Workspaces'
import OperationalDiagnostics from './OperationalDiagnostics'

const requestId = 'cea2dc5d-24fb-43cc-82b1-156e141c980a'
const time = '2026-12-02T10:00:00Z'
const count = { count: 0, truncated: false, details_truncated: false }
const snapshot = {
  request_id: requestId,
  observed_at: time,
  limits: {
    detail_limit: 5,
    history_hours: 24,
    queue_age_seconds: 30,
    queue_depth_warning: 10,
    run_stale_seconds: 30,
    worker_stale_seconds: 15,
  },
  worker: { status: 'recent', age_seconds: 2 },
  queue: { ...count, oldest_seconds: null, depth_warning: false },
  stale_runs: count,
  cleanup: count,
  recent_errors: count,
  recent_collections: count,
  findings: [],
}

function mount(component = <OperationalDiagnostics />) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } })
  render(<QueryClientProvider client={client}>{component}</QueryClientProvider>)
  return client
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'X-Request-ID': requestId },
  })
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.location.hash = ''
})

it('shows an explicit empty snapshot and distinguishes Redis failure from worker death', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(json(snapshot))
    .mockResolvedValueOnce(
      json({ ...snapshot, worker: { status: 'redis_unavailable', age_seconds: null } }),
    )
  vi.stubGlobal('fetch', fetch)
  mount()
  expect(await screen.findByText('Heartbeat recente')).toBeInTheDocument()
  expect(screen.getByText('Nenhum problema por execução na amostra')).toBeInTheDocument()
  expect(screen.getByText(/Maior espera registrada.*indisponível/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Atualizar diagnóstico' }))
  expect(await screen.findByText('Redis indisponível')).toBeInTheDocument()
  expect(screen.queryByText('Heartbeat ausente')).not.toBeInTheDocument()
  expect(fetch.mock.calls.every(([url]) => url === '/api/v1/operations/diagnostics')).toBe(true)
  expect(fetch.mock.calls.every(([, options]) => options.method == null)).toBe(true)
})

it('shows bounded counts, preserved quarantine, and unresolved collection with safe links', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      json({
        ...snapshot,
        cleanup: { ...count, count: 100, truncated: true, details_truncated: true },
        queue: { ...count, count: 10, oldest_seconds: 35, depth_warning: true },
        findings: [
          {
            code: 'cleanup_retained',
            synthetic: false,
            state: 'CLEANUP_FAILED',
            lab_id: 'isolated-lab',
            run_id: 'reservation-run',
            ended_at: time,
          },
          {
            code: 'collection_incomplete',
            synthetic: true,
            state: 'COMPLETED',
            lab_id: 'demo-lab',
            run_id: 'demo-run',
            execution_id: 'demo-test',
            complete: false,
            telemetry_available: false,
            alerts_available: false,
            without_source: false,
            window_satisfied: null,
            wait_seconds: null,
            elapsed_seconds: null,
            attempts: null,
            recorded_at: time,
          },
        ],
      }),
    ),
  )
  mount()
  expect(await screen.findByText('Limpeza falhou · reserva retida')).toBeInTheDocument()
  expect(screen.getByText('100+')).toBeInTheDocument()
  expect(screen.getByText(/Pressão na fila/)).toBeInTheDocument()
  expect(screen.getByText(/recuperação verificada do job original/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /reservation-run/ })).toHaveAttribute(
    'href',
    '#executions/reservation-run',
  )
  expect(screen.getByText(/Janela sem registro/)).toBeInTheDocument()
  expect(screen.getByText(/Demo sintético/)).toBeInTheDocument()
  expect(screen.getByText(/Até 5 detalhes/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /recuperar|liberar/i })).not.toBeInTheDocument()
})

it('drops prior values after a refresh failure and displays only the safe request ID', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(json(snapshot))
      .mockResolvedValueOnce(json({ error: { message: 'private upstream content' } }, 503))
      .mockResolvedValueOnce(json(snapshot)),
  )
  mount()
  expect(await screen.findByText('Heartbeat recente')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Atualizar diagnóstico' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(/Diagnóstico indisponível/)
  expect(screen.getByRole('alert')).toHaveTextContent(requestId)
  expect(screen.queryByText('Heartbeat recente')).not.toBeInTheDocument()
  expect(screen.queryByText('private upstream content')).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Atualizar diagnóstico' }))
  expect(await screen.findByText('Heartbeat recente')).toBeInTheDocument()
})

it('keeps the navigation and direct route out of the viewer workspace', async () => {
  window.location.hash = '#operations'
  vi.stubGlobal('scrollTo', vi.fn())
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      json({ id: 'viewer', username: 'reviewer', role: 'viewer', active: true }),
    )
    .mockResolvedValueOnce(
      json({ items: [{ id: LEGACY_WORKSPACE, name: 'Workspace legado', role: 'viewer' }] }),
    )
  vi.stubGlobal('fetch', fetch)
  mount(<App />)
  expect(await screen.findByText('Página não encontrada')).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Diagnóstico operacional' })).not.toBeInTheDocument()
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
})
