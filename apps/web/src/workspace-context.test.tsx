import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
})

it('cancels in-flight data and downloads when the workspace document closes', async () => {
  const { api, downloadFile, suspendWorkspaceRequests } = await import('./lib')
  const workspace = '00000000-0000-0000-0000-000000000002'
  history.replaceState(null, '', '/?workspace=' + workspace)
  let resolve!: (response: Partial<Response>) => void
  const delayed = new Promise<Partial<Response>>((done) => {
    resolve = done
  })
  const fetch = vi.fn((_url: string, _request: RequestInit) => delayed)
  vi.stubGlobal('fetch', fetch)
  const get = api('/campaigns')
  const file = downloadFile('/reports/run?format=json', 'report.json')
  const results = Promise.allSettled([get, file])
  for (const call of fetch.mock.calls) {
    expect(call[1].headers).toMatchObject({ 'X-Aegis-Workspace': workspace })
  }
  suspendWorkspaceRequests()
  const response = { ok: true, json: vi.fn(), blob: vi.fn() }
  resolve(response)
  expect(
    (await results).map((result) => result.status === 'rejected' && result.reason.name),
  ).toEqual(['AbortError', 'AbortError'])
  expect(response.json).not.toHaveBeenCalled()
  expect(response.blob).not.toHaveBeenCalled()
  await expect(api('/campaigns')).rejects.toMatchObject({ name: 'AbortError' })
  expect(fetch).toHaveBeenCalledTimes(2)
})
