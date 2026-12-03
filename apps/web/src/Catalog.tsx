import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ExternalLink,
  FlaskConical,
  Grid2X2,
  List,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react'
import { AtomicCatalog } from './AtomicCatalog'
import { AttackCatalogStatus, lifecycleLabels, loadTechniques } from './AttackCatalog'
import { AttackReview } from './AttackReview'
import { Badge, date, Empty, Failure, Go, Loading, Modal, PageHeading, Panel, useData } from './lib'
import type { Page, RuleTestLink, Technique, Test, User } from './types'
import { TechniqueContext } from './TechniqueContext'
import type { ObservedTelemetry, TechniqueCatalogContext } from './TechniqueContext'

const tactics: Record<string, string> = {
  reconnaissance: 'Reconhecimento',
  'resource-development': 'Recursos',
  'initial-access': 'Acesso inicial',
  execution: 'Execução',
  persistence: 'Persistência',
  'privilege-escalation': 'Escalada de privilégio',
  'defense-evasion': 'Evasão de defesa',
  'credential-access': 'Credenciais',
  discovery: 'Descoberta',
  'lateral-movement': 'Movimento lateral',
  collection: 'Coleta',
  'command-and-control': 'Comando e controle',
  exfiltration: 'Exfiltração',
  impact: 'Impacto',
}
export function Catalog({ canReview = false }: { canReview?: boolean }) {
  const [mode, setMode] = useState('demo'),
    [lifecycle, setLifecycle] = useState('active'),
    data = useQuery({
      queryKey: ['/techniques', mode, lifecycle],
      queryFn: () => loadTechniques(mode, lifecycle),
      retry: 1,
    }),
    [query, setQuery] = useState(''),
    [tactic, setTactic] = useState(''),
    [platform, setPlatform] = useState(''),
    [coverage, setCoverage] = useState(''),
    [view, setView] = useState('matrix'),
    [selected, setSelected] = useState<string | null>(null),
    [page, setPage] = useState(0)
  const client = useQueryClient()
  const refresh = () => {
    setSelected(null)
    void data.refetch()
    void client.invalidateQueries({ queryKey: ['/catalog/attack'] })
  }
  if (data.isLoading) return <Loading />
  if (data.error) return <Failure error={data.error} />
  const all = data.data!.items,
    filtered = all.filter(
      (t) =>
        `${t.id} ${t.name}`.toLowerCase().includes(query.toLowerCase()) &&
        (!tactic || t.tactics.includes(tactic)) &&
        (!platform || t.platforms.includes(platform)) &&
        (!coverage || (t.catalog_status === 'active' && t.coverage === coverage)),
    )
  const platforms = [...new Set(all.flatMap((t) => t.platforms))].sort(),
    availableTactics = [...new Set(all.flatMap((t) => t.tactics))]
  const tacticOrder = [
    ...Object.keys(tactics).filter((t) => availableTactics.includes(t)),
    ...availableTactics.filter((t) => !tactics[t]),
  ]
  return (
    <>
      <PageHeading
        eyebrow="BASE DE CONHECIMENTO"
        title="Matriz ATT&CK"
        description={`${data.data!.total} referências no estado selecionado · Enterprise v${data.data!.catalog.version} · cobertura da release atual separada do histórico`}
        action={
          <button className="button" onClick={refresh} disabled={data.isFetching}>
            <RefreshCw size={16} />
            Recarregar catálogo
          </button>
        }
      />
      <AttackCatalogStatus expectedRelease={data.data!.catalog_release_id} onRefresh={refresh} />
      {canReview && <AttackReview />}
      <div className="toolbar">
        <select
          aria-label="Modo da cobertura ATT&CK"
          value={mode}
          onChange={(e) => {
            setMode(e.target.value)
            setPage(0)
            setSelected(null)
          }}
        >
          <option value="demo">Cobertura Demo · sintética</option>
          <option value="linux">Cobertura Linux real</option>
        </select>
        <select
          aria-label="Filtrar por estado no catálogo"
          value={lifecycle}
          onChange={(e) => {
            setLifecycle(e.target.value)
            setCoverage('')
            setPage(0)
            setSelected(null)
          }}
        >
          <option value="active">Ativas na versão atual</option>
          <option value="revoked">Revogadas</option>
          <option value="deprecated">Descontinuadas</option>
          <option value="absent">Fora da versão atual</option>
          <option value="all">Todos os estados</option>
        </select>
        <div className="search">
          <Search size={17} />
          <input
            aria-label="Pesquisar técnica"
            placeholder="Buscar técnica por nome ou ID…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setPage(0)
            }}
          />
        </div>
        <select
          aria-label="Filtrar por tática"
          value={tactic}
          onChange={(e) => {
            setTactic(e.target.value)
            setPage(0)
          }}
        >
          <option value="">Todas as táticas</option>
          {tacticOrder.map((t) => (
            <option key={t} value={t}>
              {tactics[t] ?? t}
            </option>
          ))}
        </select>
        <select
          aria-label="Filtrar por plataforma"
          value={platform}
          onChange={(e) => {
            setPlatform(e.target.value)
            setPage(0)
          }}
        >
          <option value="">Todas as plataformas</option>
          {platforms.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <select
          aria-label="Filtrar por cobertura"
          disabled={!['active', 'all'].includes(lifecycle)}
          value={coverage}
          onChange={(e) => {
            setCoverage(e.target.value)
            setPage(0)
          }}
        >
          <option value="">Toda a cobertura</option>
          {['NOT_TESTED', 'DETECTED', 'OBSERVED_NOT_ALERTED', 'NO_TELEMETRY', 'INCONCLUSIVE'].map(
            (k) => (
              <option key={k} value={k}>
                {k === 'NOT_TESTED'
                  ? 'Não avaliada'
                  : k === 'DETECTED'
                    ? 'Detectada'
                    : k === 'OBSERVED_NOT_ALERTED'
                      ? 'Observada sem alerta'
                      : k === 'NO_TELEMETRY'
                        ? 'Sem telemetria'
                        : 'Inconclusiva'}
              </option>
            ),
          )}
        </select>
        <div className="segmented">
          <button
            aria-label="Visualização em matriz"
            aria-pressed={view === 'matrix'}
            onClick={() => setView('matrix')}
            className={view === 'matrix' ? 'selected' : ''}
          >
            <Grid2X2 size={17} />
          </button>
          <button
            aria-label="Visualização em tabela"
            aria-pressed={view === 'table'}
            onClick={() => setView('table')}
            className={view === 'table' ? 'selected' : ''}
          >
            <List size={17} />
          </button>
        </div>
      </div>
      <div className="matrix-description">
        <span>{filtered.length} técnicas no filtro atual</span>
        <div className="chart-legend">
          <span>
            <i className="legend-dot detection" />
            Detectada
          </span>
          <span>
            <i className="legend-dot amber" />
            Observada
          </span>
          <span>
            <i className="legend-dot blue" />
            Sem telemetria
          </span>
          <span>
            <i className="legend-dot muted" />
            Não avaliada
          </span>
        </div>
      </div>
      {!filtered.length ? (
        <Empty title="Nenhuma técnica corresponde aos filtros" />
      ) : view === 'matrix' ? (
        <div className="attack-matrix">
          {tacticOrder
            .filter((t) => !tactic || t === tactic)
            .map((t) => (
              <div className="tactic-column" key={t}>
                <header>
                  <strong>{tactics[t] ?? t}</strong>
                  <small>{filtered.filter((x) => x.tactics.includes(t)).length} técnicas</small>
                </header>
                {filtered
                  .filter((x) => x.tactics.includes(t))
                  .map((tech) => (
                    <button
                      key={tech.id}
                      onClick={() => setSelected(tech.id)}
                      className={`technique-cell coverage-${tech.coverage}`}
                    >
                      <code>{tech.id}</code>
                      <span>
                        {tech.parent_id ? '↳ ' : ''}
                        {tech.name}
                      </span>
                      {tech.catalog_status !== 'active' && (
                        <small>{lifecycleLabels[tech.catalog_status]}</small>
                      )}
                    </button>
                  ))}
              </div>
            ))}
        </div>
      ) : (
        <Panel>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Técnica</th>
                  <th>Táticas</th>
                  <th>Cobertura</th>
                  <th>Estado no catálogo</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(page * 25, (page + 1) * 25).map((t) => (
                  <tr key={t.id}>
                    <td>
                      <button className="text-link" onClick={() => setSelected(t.id)}>
                        {t.id}
                      </button>
                    </td>
                    <td>{t.name}</td>
                    <td className="muted-text">
                      {t.tactics.map((t) => tactics[t] ?? t).join(', ')}
                    </td>
                    <td>
                      {t.coverage_applicable ? (
                        <Badge value={t.coverage} />
                      ) : (
                        <span className="muted-text">Não aplicável à release atual</span>
                      )}
                    </td>
                    <td>{lifecycleLabels[t.catalog_status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pagination">
            <button className="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
              Anterior
            </button>
            <span>
              Página {page + 1} de {Math.ceil(filtered.length / 25)}
            </span>
            <button
              className="button"
              disabled={(page + 1) * 25 >= filtered.length}
              onClick={() => setPage(page + 1)}
            >
              Próxima
            </button>
          </div>
        </Panel>
      )}
      {selected && (
        <TechniqueDetails
          key={`${selected}:${mode}:${data.data!.catalog_release_id}`}
          id={selected}
          mode={mode}
          releaseId={data.data!.catalog_release_id}
          onClose={() => setSelected(null)}
          onNavigate={setSelected}
        />
      )}
      <p className="scope-note">
        Fonte oficial MITRE ATT&CK. Uma técnica catalogada só recebe cobertura após uma avaliação
        concluída na mesma release e modo selecionados. Técnicas retiradas não entram em novos
        escopos; evidências anteriores permanecem no histórico. O marcador Linux não recebe
        associação ATT&CK artificial.
      </p>
    </>
  )
}

function TechniqueDetails({
  id,
  mode,
  releaseId,
  onClose,
  onNavigate,
}: {
  id: string
  mode: string
  releaseId: string
  onClose: () => void
  onNavigate: (id: string) => void
}) {
  const data = useData<
    Technique & {
      tests: Test[]
      coverage_history: {
        run_id: string
        outcome: string
        created_at: string
        catalog_version: string | null
        catalog_release_id: string | null
        catalog_scope_recorded: boolean
      }[]
      limitation: string
      planned_rule_links: RuleTestLink[]
      mode: string
      catalog_context?: TechniqueCatalogContext
      observed_telemetry?: ObservedTelemetry[]
    }
  >(`/techniques/${id}?mode=${mode}&catalog_release_id=${releaseId}`)
  return (
    <Modal title={id} onClose={onClose}>
      {data.isLoading ? (
        <Loading />
      ) : data.error ? (
        <Failure error={data.error} />
      ) : data.data &&
        (data.data.id !== id ||
          data.data.mode !== mode ||
          (data.data.catalog_context &&
            data.data.catalog_context.catalog.release_id !== releaseId)) ? (
        <Failure error={new Error('Contexto da técnica mudou; recarregue o catálogo.')} />
      ) : (
        data.data && (
          <>
            <h2>{data.data.name}</h2>
            <p className="muted-text">
              {data.data.platforms.join(' · ')} · Dataset v{data.data.dataset_version}
            </p>
            <p className="muted-text">Estado: {lifecycleLabels[data.data.catalog_status]}</p>
            {data.data.catalog_status !== 'active' && (
              <div className="notice warning">
                Esta referência não é elegível para novas solicitações. O histórico permanece
                disponível.
              </div>
            )}
            <p className="technique-description">{data.data.description}</p>
            <a className="text-link" href={data.data.reference} target="_blank" rel="noreferrer">
              Referência oficial MITRE <ExternalLink size={15} />
            </a>
            <TechniqueContext
              context={data.data.catalog_context}
              observations={data.data.observed_telemetry}
              mode={mode}
              onNavigate={onNavigate}
            />
            <h3>
              {data.data.catalog_status === 'active'
                ? 'Simulações disponíveis'
                : 'Simulações associadas · revisão necessária'}
            </h3>
            {data.data.tests.length ? (
              data.data.tests.map((t) => (
                <div className="detail-row" key={t.id}>
                  <FlaskConical size={17} />
                  <span>{t.name}</span>
                  <span className="subtle-tag">
                    {t.available_for_new_scope === false
                      ? 'Referência indisponível'
                      : t.execution_kind === 'demo'
                        ? 'Sintético'
                        : 'Linux real · autorização separada'}
                  </span>
                </div>
              ))
            ) : (
              <p className="muted-text">Nenhuma simulação implementada para esta técnica.</p>
            )}
            <h3>Regras associadas para planejamento</h3>
            {data.data.planned_rule_links?.length ? (
              data.data.planned_rule_links.map((link) => (
                <div className="detail-row" key={link.id}>
                  <span>
                    {link.current_rule_title} · Sigma v{link.rule_version} · {link.test_id}
                  </span>
                  <span className="subtle-tag">
                    {link.review_required ? 'Revisão necessária' : 'Planejamento · não implantada'}
                  </span>
                </div>
              ))
            ) : (
              <p className="muted-text">Nenhum vínculo revisado para os testes deste modo.</p>
            )}
            <p className="muted-text">
              Associação não comprova implantação ou detecção.{' '}
              <Go to="rules">Consultar regras e revisões</Go>
            </p>
            <h3>Histórico de cobertura · {mode === 'demo' ? 'Demo sintético' : 'Linux real'}</h3>
            {data.data.coverage_history.length ? (
              data.data.coverage_history.map((h, i) => (
                <div className="detail-row" key={i}>
                  <span>
                    {date(h.created_at)}
                    <small className="catalog-history-meta">
                      {h.catalog_scope_recorded
                        ? `Enterprise v${h.catalog_version} · release ${h.catalog_release_id?.slice(0, 12)}`
                        : 'Versão do catálogo não registrada'}
                    </small>
                  </span>
                  <Badge value={h.outcome} />
                  <Go to={`executions/${h.run_id}`}>Evidências</Go>
                </div>
              ))
            ) : (
              <p className="muted-text">Técnica ainda não avaliada.</p>
            )}
            <div className="notice">{data.data.limitation}</div>
          </>
        )
      )}
    </Modal>
  )
}

export function TestLibrary({ user }: { user: User }) {
  const [tab, setTab] = useState('allowlist')
  return (
    <>
      <PageHeading
        eyebrow="SIMULAÇÕES E METADADOS"
        title="Biblioteca de testes"
        description="Consulte a allowlist e o catálogo Atomic. A importação de metadados mantém a execução desabilitada."
      />
      <div className="toolbar" role="group" aria-label="Tipo de biblioteca">
        <button
          className="button"
          aria-pressed={tab === 'allowlist'}
          onClick={() => setTab('allowlist')}
        >
          Simulações da allowlist
        </button>
        <button className="button" aria-pressed={tab === 'atomic'} onClick={() => setTab('atomic')}>
          Metadados Atomic
        </button>
      </div>
      {tab === 'atomic' ? <AtomicCatalog user={user} /> : <AllowlistLibrary />}
    </>
  )
}

function AllowlistLibrary() {
  const data = useData<Page<Test>>('/tests'),
    [query, setQuery] = useState('')
  if (data.isLoading) return <Loading />
  if (data.error) return <Failure error={data.error} />
  const tests = data.data!.items.filter((t) =>
    (t.name + ' ' + t.technique_id).toLowerCase().includes(query.toLowerCase()),
  )
  return (
    <>
      <div className="toolbar">
        <div className="search">
          <Search size={17} />
          <input
            aria-label="Pesquisar simulação"
            placeholder="Pesquisar simulação ou técnica…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <span className="subtle-tag">{tests.length} testes disponíveis</span>
      </div>
      <div className="test-grid">
        {tests.map((t) => (
          <Panel key={t.id} className="test-card">
            <div className="test-top">
              <span className="test-icon">
                <FlaskConical size={22} />
              </span>
              <span className="subtle-tag">
                {t.execution_kind === 'demo' ? 'Demo' : `${t.platform} real · opt-in`} · v
                {t.version}
              </span>
            </div>
            <h2>{t.name}</h2>
            <p>{t.description}</p>
            <div className="test-tags">
              <span className="technique-tag">{t.technique_id ?? 'Sem associação ATT&CK'}</span>
              <span className="subtle-tag">{t.platform}</span>
              {t.catalog_mapping_status &&
                t.catalog_mapping_status !== 'active' &&
                t.catalog_mapping_status !== 'unmapped' && (
                  <span className="subtle-tag">{lifecycleLabels[t.catalog_mapping_status]}</span>
                )}
            </div>
            <dl>
              <dt>Pré-requisitos</dt>
              <dd>{t.prerequisites}</dd>
              <dt>Limpeza</dt>
              <dd>{t.cleanup}</dd>
              <dt>
                {t.execution_kind === 'demo' ? 'Cenário demonstrativo' : 'Validação defensiva'}
              </dt>
              <dd>
                {t.execution_kind === 'demo' ? (
                  <Badge value={t.demo_outcome} />
                ) : (
                  'Sem SIEM: inconclusiva'
                )}
              </dd>
            </dl>
            <div className="test-footer">
              <ShieldCheck size={16} />{' '}
              {t.available_for_new_scope === false && t.approved
                ? 'Revisar referência ATT&CK antes de nova execução'
                : t.approved
                  ? t.execution_kind === 'demo'
                    ? 'Na allowlist demonstrativa'
                    : 'Allowlist revisada · exige autorização separada'
                  : 'Não aprovado'}
            </div>
          </Panel>
        ))}
      </div>
      {!tests.length && <Empty title="Nenhuma simulação encontrada" />}
      <div className="notice">
        Metadados Atomic Red Team não concedem permissão de execução. Linux aceita somente o
        marcador benigno em runner previamente fixado e autorizado.
      </div>
    </>
  )
}
