import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { AttackDomainView } from './AttackDomainView'

const release = {
  domain: 'ics-attack',
  release_id: '1'.repeat(64),
  version: '20.1',
  tactics: [{ id: 'TA0107', slug: 'inhibit-response-function', name: 'Inhibit Response Function' }],
  platforms: ['Windows'],
}
const older = { ...release, release_id: '2'.repeat(64), version: '19.2' }
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body })

function mount(matrix = false) {
  const request = vi.fn(async (url: string) => {
    if (url.endsWith('/releases')) return ok({ items: [release, older] })
    const query = new URL(url, 'http://localhost').searchParams
    const scope = Object.fromEntries(query)
    expect(scope.domain).toBe(release.domain)
    const selected = scope.release_id === release.release_id ? release : older
    const retired = scope.lifecycle === 'revoked'
    return ok({
      selection: scope,
      release: selected,
      tactics: release.tactics,
      counts: {
        matching_references: 1,
        catalogued_techniques: retired ? 0 : 1,
        evaluated_techniques: 0,
        valid_tests: 0,
        detected_percentage: null,
      },
      items: [
        {
          id: 'T0803',
          name: retired ? 'Retired reference' : 'Block Command Message',
          tactics: [release.tactics[0].slug],
          lifecycle: retired ? 'revoked' : 'active',
          coverage: retired ? null : 'NOT_TESTED',
        },
      ],
    })
  })
  vi.stubGlobal('fetch', request)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AttackDomainView matrix={matrix}>
        <h1>Indicadores Enterprise e histórico legado</h1>
      </AttackDomainView>
    </QueryClientProvider>,
  )
  return request
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('shows the ICS matrix with the selected release scope and keeps Enterprise separate', async () => {
  const request = mount(true)
  expect(request).not.toHaveBeenCalled()
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'ICS' }))
  const matrix = await screen.findByRole('region', { name: 'Técnicas de ICS por tática' })
  expect(within(matrix).getByText('Não avaliado')).toBeInTheDocument()
  expect(screen.getByText('Sem denominador válido')).toBeInTheDocument()
  expect(screen.queryByText(/histórico legado/)).not.toBeInTheDocument()
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Release ATT&CK para ICS' }),
    older.release_id,
  )
  expect(await screen.findByText('Block Command Message')).toBeInTheDocument()
  expect(request).toHaveBeenLastCalledWith(
    expect.stringContaining(`domain=ics-attack&release_id=${older.release_id}`),
    expect.anything(),
  )
  await user.click(screen.getByRole('button', { name: 'Enterprise' }))
  expect(screen.getByText(/histórico legado/)).toBeInTheDocument()
  expect(screen.queryByText('Block Command Message')).not.toBeInTheDocument()
})

it('applies filters to the snapshot and excludes retired techniques from the denominator', async () => {
  const request = mount()
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'ICS' }))
  expect(await screen.findByText('Não avaliado')).toBeInTheDocument()
  await user.selectOptions(screen.getByLabelText('Filtrar por plataforma'), 'Windows')
  await user.selectOptions(screen.getByLabelText('Filtrar por estado no catálogo'), 'revoked')
  await user.click(screen.getByRole('button', { name: 'Aplicar filtros' }))
  expect(await screen.findByText('Retired reference')).toBeInTheDocument()
  expect(screen.getByText('Não aplicável à release atual')).toBeInTheDocument()
  expect(screen.queryByText('Não avaliado')).not.toBeInTheDocument()
  expect(request).toHaveBeenLastCalledWith(
    expect.stringContaining('platform=Windows&lifecycle=revoked'),
    expect.anything(),
  )
})
