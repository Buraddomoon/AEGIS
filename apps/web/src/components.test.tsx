import { render, screen, waitFor, cleanup, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Badge, Modal } from './lib'
import { Catalog } from './Catalog'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
const techniques = [
  {
    id: 'T1059.004',
    name: 'Unix Shell',
    description: 'Official fixture metadata',
    tactics: ['execution'],
    platforms: ['Linux'],
    parent_id: 'T1059',
    reference: 'https://attack.mitre.org/techniques/T1059/004/',
    dataset_version: '20.0',
    coverage: 'NOT_TESTED',
    catalog_status: 'active',
    coverage_applicable: true,
  },
]
function renderCatalog() {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Catalog />
    </QueryClientProvider>,
  )
}
describe('Coverage and catalog states', () => {
  it('labels observed events without claiming detection', () => {
    render(<Badge value="OBSERVED_NOT_ALERTED" />)
    expect(screen.getByText('Observado sem alerta')).toBeInTheDocument()
    expect(screen.queryByText('Detectado')).not.toBeInTheDocument()
  })
  it('filters techniques and shows an explicit empty result', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          items: techniques,
          total: 1,
          catalog: { release_id: 'a'.repeat(64), version: '20.0' },
          catalog_release_id: 'a'.repeat(64),
        }),
      }),
    )
    renderCatalog()
    const matrix = await screen.findByRole('region', { name: 'Técnicas por tática' })
    expect(within(matrix).getByRole('button', { name: /Unix Shell.*Não avaliado/ })).toBeVisible()
    await userEvent.type(screen.getByLabelText('Pesquisar técnica'), 'nonexistent')
    expect(screen.getByText('Nenhuma técnica corresponde aos filtros')).toBeInTheDocument()
    await userEvent.clear(screen.getByLabelText('Pesquisar técnica'))
    await userEvent.selectOptions(screen.getByLabelText('Filtrar por cobertura'), 'DETECTED')
    expect(screen.queryByText(/Unix Shell/)).not.toBeInTheDocument()
    expect(screen.getByText('Nenhuma técnica corresponde aos filtros')).toBeInTheDocument()
  })
  it('shows API errors instead of fabricated catalog values', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        json: async () => ({ error: { message: 'Banco indisponível' } }),
      }),
    )
    renderCatalog()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Banco indisponível'), {
      timeout: 4000,
    })
    expect(screen.queryByText(/Unix Shell/)).not.toBeInTheDocument()
  })
})

it('uses the dialog heading as its name and leaves a refused Escape open', () => {
  const showModal = HTMLDialogElement.prototype.showModal
  const close = HTMLDialogElement.prototype.close
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
  try {
    const onClose = vi.fn()
    const mounted = render(
      <Modal title="Revisar" onClose={onClose}>
        Em processamento
      </Modal>,
    )
    const dialog = screen.getByRole('dialog', { name: 'Revisar' })
    const cancel = new Event('cancel', { cancelable: true })
    expect(dialog.dispatchEvent(cancel)).toBe(false)
    expect(onClose).toHaveBeenCalledOnce()
    expect(dialog).toHaveAttribute('open')
    mounted.unmount()
    expect(dialog).not.toHaveAttribute('open')
  } finally {
    if (showModal) HTMLDialogElement.prototype.showModal = showModal
    else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
    if (close) HTMLDialogElement.prototype.close = close
    else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
  }
})
