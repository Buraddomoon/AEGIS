import { useQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { api, ApiError, date, Empty, Go, labels, Loading, PageHeading, Panel } from './lib'

const workerStates = {
  recent: ['Heartbeat recente', 'O Redis registrou um heartbeat recente do processo worker.'],
  missing: [
    'Heartbeat ausente',
    'Confirme se o processo worker está ativo e revise seus logs locais. A fila permanece no PostgreSQL e os prazos continuam correndo.',
  ],
  stale: [
    'Heartbeat vencido',
    'Revise o processo worker e seus logs locais. Verifique o prazo das execuções em fila antes de solicitar outra.',
  ],
  invalid: [
    'Heartbeat inconclusivo',
    'Revise o relógio da API e do worker e a configuração do heartbeat no Redis.',
  ],
  redis_unavailable: [
    'Redis indisponível',
    'A API não conseguiu ler o heartbeat. Verifique o Redis e mantenha os jobs na fila do PostgreSQL.',
  ],
} as const

type Count = { count: number; truncated: boolean; details_truncated: boolean }
type Finding = {
  run_id: string
  lab_id: string
  state: string
  synthetic: boolean
  deadline_at?: string | null
} & (
  | { code: 'queue_wait'; wait_seconds: number | null; deadline_expired: boolean }
  | { code: 'run_heartbeat'; heartbeat_at: string | null }
  | { code: 'cleanup_retained' | 'run_error'; ended_at: string | null }
  | {
      code: 'collection_incomplete'
      execution_id: string
      recorded_at: string
      attempts: number | null
      alerts_available: boolean
      complete: boolean
      telemetry_available: boolean
      without_source: boolean
      window_satisfied: boolean | null
      wait_seconds: number | null
      elapsed_seconds: number | null
    }
)

type Snapshot = {
  request_id: string
  observed_at: string
  limits: {
    detail_limit: number
    history_hours: number
    queue_age_seconds: number
    queue_depth_warning: number
    run_stale_seconds: number
    worker_stale_seconds: number
  }
  worker: { status: keyof typeof workerStates; age_seconds: number | null }
  queue: Count & { oldest_seconds: number | null; depth_warning: boolean }
  stale_runs: Count
  cleanup: Count
  recent_errors: Count
  recent_collections: Count
  findings: Finding[]
}

function findingsText(item: Finding) {
  switch (item.code) {
    case 'queue_wait':
      return {
        title: item.deadline_expired ? 'Prazo da fila vencido' : 'Espera prolongada na fila',
        fact: `Espera registrada: ${seconds(item.wait_seconds)}.`,
        next: 'Verifique o heartbeat e aguarde a revalidação do worker antes de solicitar outra execução.',
      }
    case 'run_heartbeat':
      return {
        title: item.heartbeat_at
          ? 'Execução sem atualização recente'
          : 'Heartbeat da execução ausente',
        fact: item.heartbeat_at
          ? `Último registro em ${date(item.heartbeat_at)}.`
          : 'Progresso inconclusivo.',
        next: 'Abra a execução, confira o último passo persistido e aguarde a reconciliação do worker. Mantenha a reserva do laboratório.',
      }
    case 'cleanup_retained':
      return {
        title: 'Limpeza falhou · reserva retida',
        fact: item.ended_at
          ? `Falha registrada em ${date(item.ended_at)}.`
          : 'Limpeza não confirmada.',
        next: item.synthetic
          ? 'Revise os passos da execução e confirme que o contexto sintético foi descartado antes da revisão administrativa.'
          : 'Solicite recuperação verificada do job original. Preserve a reserva e evite repetir a execução.',
      }
    case 'run_error':
      return {
        title: labels[item.state] ?? 'Falha de execução',
        fact: item.ended_at
          ? `Estado registrado em ${date(item.ended_at)}.`
          : 'Horário indisponível.',
        next: 'Revise a linha do tempo da execução, o prazo e o estado da limpeza antes de considerar nova solicitação.',
      }
    case 'collection_incomplete': {
      const fact = item.without_source
        ? 'O escopo da execução estava sem fonte de coleta disponível.'
        : [
            item.complete
              ? 'Coleta registrada como completa.'
              : 'Coleta registrada como incompleta.',
            item.alerts_available
              ? 'Consulta de alertas disponível.'
              : 'Disponibilidade de alertas não confirmada.',
            item.telemetry_available
              ? 'Fonte de telemetria disponível.'
              : 'Disponibilidade de telemetria não confirmada.',
          ].join(' ')
      return {
        title: 'Disponibilidade limitada da coleta',
        fact,
        next: item.synthetic
          ? 'Consulte os resultados do teste sintético na execução.'
          : 'Confira o binding revisado, a disponibilidade da fonte e o orçamento de ingestão na execução.',
      }
    }
  }
}

function seconds(value: number | null) {
  return value == null ? 'indisponível' : `${value} s`
}

function count(value: Count) {
  return value.truncated ? `${value.count}+` : value.count
}

export default function OperationalDiagnostics() {
  const query = useQuery({
    queryKey: ['/operations/diagnostics'],
    queryFn: ({ signal }) =>
      api<Snapshot>('/operations/diagnostics', {
        signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      }),
    retry: false,
    refetchInterval: 15_000,
  })
  const data = query.isError ? undefined : query.data
  const errorId = query.error instanceof ApiError ? query.error.requestId : null
  return (
    <>
      <PageHeading
        title="Diagnóstico operacional"
        description="Estado da fila, da limpeza e da coleta. Consulte os vereditos e as evidências na execução."
        action={
          <button
            type="button"
            className="button secondary"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            <RefreshCw size={16} /> Atualizar diagnóstico
          </button>
        }
      />
      {query.isLoading && <Loading />}
      {query.isError && (
        <div className="notice danger" role="alert">
          <p>
            Diagnóstico indisponível. Verifique a API e a prontidão do PostgreSQL e do Redis.
            {errorId && (
              <>
                <br />
                ID da solicitação <code>{errorId}</code>
              </>
            )}
          </p>
        </div>
      )}
      {data && (
        <>
          <Panel title="Disponibilidade e fila" className="operational-panel">
            <div className="operational-summary">
              <div>
                <h3>Worker e Redis</h3>
                <strong role="status">{workerStates[data.worker.status][0]}</strong>
                <p>{workerStates[data.worker.status][1]}</p>
                <p>
                  Idade: {seconds(data.worker.age_seconds)} · limiar:{' '}
                  {data.limits.worker_stale_seconds} s
                </p>
              </div>
              <div>
                <h3>Fila no PostgreSQL</h3>
                <strong>{count(data.queue)} na fila</strong>
                <p>Maior espera registrada: {seconds(data.queue.oldest_seconds)}</p>
                {data.queue.depth_warning && (
                  <p className="operational-warning">
                    Pressão na fila: limiar de {data.limits.queue_depth_warning} jobs atingido.
                    Acompanhe a evolução da fila e a disponibilidade do worker.
                  </p>
                )}
                <p>
                  Alerta de espera a partir de {data.limits.queue_age_seconds} s ou após o prazo do
                  job.
                </p>
              </div>
            </div>
          </Panel>
          <Panel
            title="Problemas acionáveis"
            subtitle={`Heartbeat da execução considerado antigo a partir de ${data.limits.run_stale_seconds} s.`}
            className="operational-panel"
          >
            <dl className="operational-counts">
              <div>
                <dt>Execuções sem heartbeat recente</dt>
                <dd>{count(data.stale_runs)}</dd>
              </div>
              <div>
                <dt>Reservas retidas por falha de limpeza</dt>
                <dd>{count(data.cleanup)}</dd>
              </div>
              <div>
                <dt>Execuções com erro em {data.limits.history_hours} h</dt>
                <dd>{count(data.recent_errors)}</dd>
              </div>
              <div>
                <dt>Coletas com disponibilidade limitada em {data.limits.history_hours} h</dt>
                <dd>{count(data.recent_collections)}</dd>
              </div>
            </dl>
            {data.findings.length === 0 ? (
              <Empty title="Nenhum problema por execução na amostra">
                Consulte a disponibilidade acima. Sem registros de coleta limitada, a
                disponibilidade de fontes externas permanece sem confirmação aqui.
              </Empty>
            ) : (
              <ul className="operational-findings">
                {data.findings.map((item) => {
                  const detail = findingsText(item)
                  return (
                    <li
                      key={`${item.code}:${item.code === 'collection_incomplete' ? item.execution_id : item.run_id}`}
                    >
                      <h3>{detail.title}</h3>
                      <p>
                        {item.synthetic ? 'Demo sintético' : 'Ambiente real'} ·{' '}
                        {labels[item.state] ?? item.state}
                      </p>
                      <p>{detail.fact}</p>
                      {item.code === 'collection_incomplete' && (
                        <>
                          <p>
                            Teste <code>{item.execution_id}</code> · {date(item.recorded_at)}
                          </p>
                          <p>
                            Janela{' '}
                            {item.window_satisfied == null
                              ? 'sem registro'
                              : item.window_satisfied
                                ? 'atingida'
                                : 'não atingida'}
                            {' · '}Espera aprovada: {seconds(item.wait_seconds)}
                            {' · '}Duração registrada: {seconds(item.elapsed_seconds)}
                            {' · '}Tentativas: {item.attempts ?? 'indisponíveis'}
                          </p>
                        </>
                      )}
                      {item.deadline_at && <p>Prazo da execução: {date(item.deadline_at)}</p>}
                      <p>{detail.next}</p>
                      <p>
                        Laboratório <code>{item.lab_id}</code>
                      </p>
                      <Go to={`executions/${item.run_id}`}>
                        Ver execução <code>{item.run_id}</code>
                      </Go>
                    </li>
                  )
                })}
              </ul>
            )}
            {[
              data.queue,
              data.stale_runs,
              data.cleanup,
              data.recent_errors,
              data.recent_collections,
            ].some((group) => group.details_truncated) && (
              <p>
                Até {data.limits.detail_limit} detalhes por categoria. Abra Execuções para consultar
                outros registros.
              </p>
            )}
            <p>
              Observação em {date(data.observed_at)} · ID da solicitação{' '}
              <code>{data.request_id}</code>
            </p>
          </Panel>
        </>
      )}
    </>
  )
}
