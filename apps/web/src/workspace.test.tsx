import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { FileChartColumn, Layers } from 'lucide-react'
import Login from './Login'
import Overview, { OutcomeSummary } from './Overview'
import { QuickNavigation } from './QuickNavigation'
import App from './App'
import { LEGACY_WORKSPACE } from './Workspaces'

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  window.location.hash = ''
})
const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body })
const workspace = (role: string) => ({
  items: [{ id: LEGACY_WORKSPACE, name: 'Workspace legado', role }],
})
const coverage = {
  catalogued_techniques: null,
  evaluated_techniques: null,
  total_runs: 0,
  completed_tests: 0,
  valid_tests: 0,
  detected_percentage: null,
  outcomes: {},
  trend: [],
  denominator: 'Nenhum teste válido.',
  limitation: 'Dados sintéticos.',
}
function queryRender(element: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  return render(<QueryClientProvider client={client}>{element}</QueryClientProvider>)
}

describe('Workspace access and navigation', () => {
  it('reveals a password without submitting the form or losing its value', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    render(<Login onLogin={vi.fn()} />)
    const password = screen.getByLabelText('Senha')
    await userEvent.type(password, 'local-test-password')
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar senha' }))
    expect(password).toHaveAttribute('type', 'text')
    expect(password).toHaveValue('local-test-password')
    expect(screen.getByRole('button', { name: 'Ocultar senha' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Ocultar senha' }))
    expect(password).toHaveAttribute('type', 'password')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('keeps a failed login on the form and announces the API error', async () => {
    const onLogin = vi.fn()
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(json({ error: { message: 'Credenciais inválidas' } }, 401)),
    )
    render(<Login onLogin={onLogin} />)
    await userEvent.type(screen.getByLabelText('Usuário'), 'preview')
    await userEvent.type(screen.getByLabelText('Senha'), 'wrong-password')
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Credenciais inválidas')
    expect(onLogin).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeEnabled()
  })

  it('keeps the MFA challenge and credentials during a language change', async () => {
    const account = { id: 'mfa-user', username: 'demo', role: 'viewer', active: true }
    const onLogin = vi.fn()
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(json({ mfa_required: true }))
      .mockResolvedValueOnce(json({ user: account }))
    vi.stubGlobal('fetch', fetcher)
    render(<Login onLogin={onLogin} />)
    await userEvent.type(screen.getByLabelText('Usuário'), account.username)
    await userEvent.type(screen.getByLabelText('Senha'), 'local-test-password')
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(await screen.findByLabelText(/Código do autenticador/)).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByRole('combobox'), 'en')
    expect(screen.getByLabelText('Username')).toHaveValue(account.username)
    expect(screen.getByLabelText('Password')).toHaveValue('local-test-password')
    await userEvent.type(screen.getByLabelText('Authenticator or recovery code'), '123456')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(onLogin).toHaveBeenCalledWith(account)
    expect(JSON.parse(fetcher.mock.calls[1][1].body).factor).toBe('123456')
  })

  it('searches page names without requiring Portuguese accents and supports Enter', async () => {
    const close = vi.fn()
    render(
      <QuickNavigation
        groups={[
          {
            group: 'OPERAÇÕES',
            items: [
              { id: 'campaigns', label: 'Campanhas', icon: Layers },
              { id: 'reports', label: 'Relatórios', icon: FileChartColumn },
            ],
          },
        ]}
        onClose={close}
      />,
    )
    const search = screen.getByRole('searchbox', { name: 'Pesquisar páginas' })
    expect(search).toHaveFocus()
    await userEvent.type(search, 'relatorio')
    expect(screen.getByRole('link', { name: /Relatórios/ })).toHaveAttribute('href', '#reports')
    expect(screen.queryByRole('link', { name: /Campanhas/ })).not.toBeInTheDocument()
    await userEvent.keyboard('{Enter}')
    expect(window.location.hash).toBe('#reports')
    expect(close).toHaveBeenCalledOnce()
  })

  it('keeps an unmatched search explicit and does not navigate on Enter', async () => {
    const close = vi.fn()
    render(<QuickNavigation groups={[]} onClose={close} />)
    await userEvent.type(screen.getByRole('searchbox'), 'missing{Enter}')
    expect(screen.getByText(/Nenhuma página encontrada/)).toBeInTheDocument()
    expect(close).not.toHaveBeenCalled()
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { bubbles: true, cancelable: true }))
    expect(close).toHaveBeenCalledOnce()
  })

  it('does not claim an expired session on the first unauthenticated visit', async () => {
    vi.stubGlobal('scrollTo', vi.fn())
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(json({ error: { message: 'Autenticação necessária' } }, 401)),
    )
    queryRender(<App />)
    expect(
      await screen.findByRole('form', { name: 'Acessar console' }, { timeout: 4000 }),
    ).toBeInTheDocument()
    expect(
      screen.queryByText('Sessão expirada ou revogada. Entre novamente.'),
    ).not.toBeInTheDocument()
  })

  it('keeps the login form mounted during a repeated anonymous identity request', async () => {
    let resolveRetry: (response: unknown) => void = () => {}
    const retry = new Promise((resolve) => {
      resolveRetry = resolve
    })
    const anonymous = json({ error: { message: 'Autenticação necessária' } }, 401)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(anonymous).mockReturnValueOnce(retry))
    const client = new QueryClient({
      defaultOptions: { queries: { retryDelay: 0, gcTime: 0 } },
    })
    render(
      <QueryClientProvider client={client}>
        <App />
      </QueryClientProvider>,
    )
    resolveRetry(anonymous)
    const username = await screen.findByLabelText('Usuário', {}, { timeout: 4000 })
    await userEvent.type(username, 'draft')
    vi.mocked(fetch).mockReturnValue(new Promise(() => {}))
    void client.refetchQueries({ queryKey: ['/auth/me'] })
    await waitFor(() => expect(client.isFetching({ queryKey: ['/auth/me'] })).toBe(1))
    expect(screen.getByLabelText('Usuário')).toHaveValue('draft')
  })

  it('opens the workspace after login even after a repeated unauthenticated response', async () => {
    vi.stubGlobal('scrollTo', vi.fn())
    let signedIn = false
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/auth/login')) {
          signedIn = true
          return json({
            user: { id: 'preview', username: 'preview', role: 'administrator', active: true },
          })
        }
        if (url.endsWith('/auth/me'))
          return signedIn
            ? json({ id: 'preview', username: 'preview', role: 'administrator', active: true })
            : json({ error: { message: 'Autenticação necessária' } }, 401)
        if (url.endsWith('/workspaces')) return json(workspace('administrator'))
        return json(
          url.endsWith('/coverage') ? coverage : { items: [], total: 0, worker_online: false },
        )
      }),
    )
    queryRender(<App />)
    await screen.findByRole('form', { name: 'Acessar console' }, { timeout: 4000 })
    fireEvent(
      window,
      new CustomEvent('aegis-session-ended', {
        detail: 'Sessão expirada ou revogada. Entre novamente.',
      }),
    )
    await userEvent.type(screen.getByLabelText('Usuário'), 'preview')
    await userEvent.type(screen.getByLabelText('Senha'), 'local-test-password')
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(
      await screen.findByRole('navigation', { name: 'Navegação principal' }),
    ).toBeInTheDocument()
  })

  it('shows a signed-in account without membership before fetching workspace data', async () => {
    vi.stubGlobal('scrollTo', vi.fn())
    const fetch = vi.fn(async (url: string) =>
      url.endsWith('/auth/me')
        ? json({ id: 'no-membership', username: 'reviewer', role: 'viewer', active: true })
        : json({ items: [] }),
    )
    vi.stubGlobal('fetch', fetch)
    queryRender(<App />)
    expect(
      await screen.findByRole('heading', { name: 'Esta conta ainda não tem acesso ao console.' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('navigation', { name: 'Navegação principal' }),
    ).not.toBeInTheDocument()
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/v1/auth/me', '/api/v1/workspaces'])
  })

  it('preserves the session-expired notice when concurrent requests report revocation', async () => {
    vi.stubGlobal('scrollTo', vi.fn())
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        json(
          url.endsWith('/auth/me')
            ? { id: 'operator', username: 'operator', role: 'operator', active: true }
            : url.endsWith('/workspaces')
              ? workspace('operator')
              : url.endsWith('/coverage')
                ? coverage
                : url.endsWith('/connectors')
                  ? { items: [], worker_online: false }
                  : { items: [], total: 0 },
        ),
      ),
    )
    queryRender(<App />)
    await screen.findByRole('navigation', { name: 'Navegação principal' })
    for (let index = 0; index < 2; index++)
      fireEvent(
        window,
        new CustomEvent('aegis-session-ended', {
          detail: 'Sessão expirada ou revogada. Entre novamente.',
        }),
      )
    expect(
      await screen.findByText('Sessão expirada ou revogada. Entre novamente.'),
    ).toBeInTheDocument()
  })
})

describe('Overview keeps unavailable and synthetic data explicit', () => {
  it.each([
    ['disconnected', 'Desconectado'],
    ['configured_unverified', 'Configurado · não verificado'],
  ])('displays Elastic Security as %s', async (status, label) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith('/coverage')
          ? json(coverage)
          : url.endsWith('/connectors')
            ? json({
                items: [
                  {
                    id: 'elastic-security',
                    name: 'Elastic Security',
                    description: 'Consulta somente leitura',
                    status,
                    synthetic: false,
                  },
                ],
                worker_online: false,
              })
            : json({ items: [], total: 0 }),
      ),
    )
    queryRender(
      <Overview user={{ id: 'viewer', username: 'viewer', role: 'viewer', active: true }} />,
    )
    const connector = await screen.findByText('Elastic Security')
    expect(connector.parentElement?.parentElement).toHaveTextContent(label)
  })

  it('does not turn connector errors into an offline worker or a success claim', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith('/coverage')
          ? json(coverage)
          : url.endsWith('/connectors')
            ? json({ error: { message: 'Integrações indisponíveis' } }, 503)
            : json({ items: [], total: 0 }),
      ),
    )
    queryRender(
      <Overview user={{ id: 'viewer', username: 'viewer', role: 'viewer', active: true }} />,
    )
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2), { timeout: 4000 })
    expect(screen.queryByText('Worker sem heartbeat recente')).not.toBeInTheDocument()
    expect(screen.queryByText('Worker disponível')).not.toBeInTheDocument()
    expect(screen.getByText('Catálogo atual indisponível')).toBeInTheDocument()
    expect(screen.queryByText('0%')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nova campanha' })).not.toBeInTheDocument()
  })

  it('includes failed executions in the result breakdown without relabeling them', () => {
    const { container } = render(
      <OutcomeSummary outcomes={{ DETECTED: 2, EXECUTION_FAILED: 3, INCONCLUSIVE: 1 }} />,
    )
    expect(container.querySelector('.outcome-ring strong')).toHaveTextContent('6')
    expect(screen.getByText('Falha na execução')).toBeInTheDocument()
    expect(screen.getByText('Simulação sintética')).toBeInTheDocument()
  })
})
