import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { InvestigationAssistance } from './InvestigationAssistance'
import type { RunDetail } from './types'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
})

it('shows hypotheses as text and requires review before importing Sigma', async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  const sigma = 'title: Rascunho experimental'
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        run_id: 'run',
        profile: 'aegis-assistance/1',
        facts: [],
        hypotheses: ['<b>Hipótese</b>'],
        sigma,
      }),
    )
    .mockResolvedValueOnce(Response.json({}))
  vi.stubGlobal('fetch', fetch)
  const run = { id: 'run', executions: [] } as unknown as RunDetail
  render(
    <QueryClientProvider client={new QueryClient()}>
      <InvestigationAssistance run={run} onEvent={vi.fn()} />
    </QueryClientProvider>,
  )
  const actor = userEvent.setup()
  await actor.click(screen.getByRole('button', { name: 'Gerar rascunho de investigação' }))
  expect(await screen.findByText('<b>Hipótese</b>')).toBeInTheDocument()
  const save = screen.getByRole('button', { name: 'Salvar versão Sigma' })
  expect(save).toBeDisabled()
  expect(fetch).toHaveBeenCalledTimes(1)
  await actor.click(screen.getByRole('checkbox'))
  await actor.click(save)
  await waitFor(() =>
    expect(fetch).toHaveBeenLastCalledWith(
      '/api/v1/rules',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ content: sigma }) }),
    ),
  )
})
