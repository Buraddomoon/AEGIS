import { useEffect, useRef, useState } from 'react'
import { api, Modal, Panel, useAction } from './lib'
import type { EventRecord, RunDetail } from './types'

interface Draft {
  run_id: string
  profile: string
  draft_sha256: string
  sigma_sha256: string | null
  sources_truncated: boolean
  facts: { event_id: string; evidence_hash: string; kind: string }[]
  hypotheses: string[]
  sigma: string | null
}

export function InvestigationAssistance({
  run,
  onEvent,
}: {
  run: RunDetail
  onEvent: (event: EventRecord) => void
}) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [reviewed, setReviewed] = useState(false)
  const activeRequest = useRef<AbortController | null>(null)
  const { busy, run: perform } = useAction()
  useEffect(() => () => activeRequest.current?.abort(), [])

  const generate = () => {
    const request = new AbortController()
    activeRequest.current?.abort()
    activeRequest.current = request
    setDraft(null)
    setReviewed(false)
    void perform(async () => {
      const result = await api<Draft>(`/executions/${run.id}/assistance`, {
        method: 'POST',
        signal: request.signal,
      })
      if (!request.signal.aborted && result.run_id === run.id) setDraft(result)
    }, 'Rascunho sintético preparado para leitura.')
  }

  const save = (content: string) =>
    perform(async () => {
      await api('/rules', { method: 'POST', body: JSON.stringify({ content }) })
      setDraft(null)
      setReviewed(false)
    }, 'Versão Sigma registrada no inventário. Nenhuma regra foi implantada.')

  return (
    <Panel
      title="Assistência de investigação"
      subtitle="Provedor local de demonstração · dados sintéticos"
    >
      <button className="button" type="button" disabled={busy} onClick={generate}>
        Gerar rascunho de investigação
      </button>
      {draft && (
        <Modal title="Revisar rascunho de investigação" onClose={() => setDraft(null)}>
          <h3>Fatos registrados</h3>
          {draft.facts.length ? (
            <ul>
              {draft.facts.map((fact) => {
                const event = run.executions
                  .flatMap((execution) => execution.events)
                  .find(
                    (candidate) =>
                      candidate.id === fact.event_id && candidate.sha256 === fact.evidence_hash,
                  )
                return (
                  <li key={fact.event_id}>
                    {fact.kind === 'alert' ? 'Alerta' : 'Telemetria'} · {fact.event_id}
                    {event && (
                      <button
                        className="text-link"
                        onClick={() => {
                          setDraft(null)
                          onEvent(event)
                        }}
                      >
                        Inspecionar evento
                      </button>
                    )}
                    <code>{fact.evidence_hash}</code>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p>Nenhuma evidência citada.</p>
          )}
          {draft.sources_truncated && <p>O rascunho consultou até 20 evidências.</p>}
          <h3>Hipóteses do provedor</h3>
          <ul>
            {draft.hypotheses.map((hypothesis, index) => (
              <li key={index}>{hypothesis}</li>
            ))}
          </ul>
          <p>
            <code>
              {draft.profile} · {draft.draft_sha256}
            </code>
          </p>
          {draft.sigma && (
            <>
              <h3>Rascunho Sigma</h3>
              <p>
                Parsing pySigma concluído. Revise o conteúdo antes de registrá-lo no inventário.
              </p>
              <pre>{draft.sigma}</pre>
              <p>
                <code>{draft.sigma_sha256}</code>
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={reviewed}
                  onChange={(event) => setReviewed(event.target.checked)}
                />
                Revisei a regra e confirmo o armazenamento desta versão.
              </label>
              <button
                className="button primary"
                disabled={busy || !reviewed}
                onClick={() => {
                  if (draft.sigma && reviewed) void save(draft.sigma)
                }}
              >
                Salvar versão Sigma
              </button>
            </>
          )}
        </Modal>
      )}
    </Panel>
  )
}
