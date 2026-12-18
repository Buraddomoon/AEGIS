import { countMessage, labels, messages, number, statusLabel } from './i18n'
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
import { AttackDomainView } from './AttackDomainView'
import {
  Badge,
  date,
  Empty,
  Failure,
  Go,
  Loading,
  Modal,
  PageHeading,
  Panel,
  TableScroll,
  useData,
} from './lib'
import type { Page, RuleTestLink, Technique, Test, User } from './types'
import { TechniqueContext } from './TechniqueContext'
import type { ObservedTelemetry, TechniqueCatalogContext } from './TechniqueContext'

const catalog = messages.catalog

const tactics: Readonly<Partial<Record<string, string>>> = Object.setPrototypeOf(
  {
    get reconnaissance() {
      return catalog.tacticReconnaissance
    },
    get 'resource-development'() {
      return catalog.tacticResources
    },
    get 'initial-access'() {
      return catalog.tacticInitialAccess
    },
    get execution() {
      return catalog.tacticExecution
    },
    get persistence() {
      return catalog.tacticPersistence
    },
    get 'privilege-escalation'() {
      return catalog.tacticPrivilegeEscalation
    },
    get 'defense-evasion'() {
      return catalog.tacticDefenseEvasion
    },
    get 'credential-access'() {
      return catalog.tacticCredentials
    },
    get discovery() {
      return catalog.tacticDiscovery
    },
    get 'lateral-movement'() {
      return catalog.tacticLateralMovement
    },
    get collection() {
      return catalog.tacticCollection
    },
    get 'command-and-control'() {
      return catalog.tacticCommandControl
    },
    get exfiltration() {
      return catalog.tacticExfiltration
    },
    get impact() {
      return catalog.tacticImpact
    },
  },
  null,
)
export function Catalog({ canReview = false }: { canReview?: boolean }) {
  return (
    <AttackDomainView matrix>
      <EnterpriseCatalog canReview={canReview} />
    </AttackDomainView>
  )
}

function EnterpriseCatalog({ canReview }: { canReview: boolean }) {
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
        eyebrow={catalog.matrixEyebrow}
        title={catalog.matrixTitle}
        description={catalog.matrixSummary(number(data.data!.total), data.data!.catalog.version)}
        action={
          <button className="button" onClick={refresh} disabled={data.isFetching}>
            <RefreshCw size={16} />
            {catalog.refresh}
          </button>
        }
      />
      <AttackCatalogStatus expectedRelease={data.data!.catalog_release_id} onRefresh={refresh} />
      {canReview && <AttackReview />}
      <div className="toolbar">
        <select
          aria-label={catalog.matrixMode}
          value={mode}
          onChange={(e) => {
            setMode(e.target.value)
            setPage(0)
            setSelected(null)
          }}
        >
          <option value="demo">{catalog.demoCoverage}</option>
          <option value="linux">{catalog.linuxCoverage}</option>
        </select>
        <select
          aria-label={catalog.lifecycleFilter}
          value={lifecycle}
          onChange={(e) => {
            setLifecycle(e.target.value)
            setCoverage('')
            setPage(0)
            setSelected(null)
          }}
        >
          <option value="active">{catalog.lifecycleActive}</option>
          <option value="revoked">{catalog.lifecycleRevoked}</option>
          <option value="deprecated">{catalog.lifecycleDeprecated}</option>
          <option value="absent">{catalog.lifecycleAbsent}</option>
          <option value="all">{catalog.lifecycleAll}</option>
        </select>
        <div className="search">
          <Search size={17} />
          <input
            aria-label={catalog.searchTechnique}
            placeholder={catalog.techniquePlaceholder}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setPage(0)
            }}
          />
        </div>
        <select
          aria-label={catalog.tacticFilter}
          value={tactic}
          onChange={(e) => {
            setTactic(e.target.value)
            setPage(0)
          }}
        >
          <option value="">{catalog.tacticsAll}</option>
          {tacticOrder.map((t) => (
            <option key={t} value={t}>
              {tactics[t] ?? t}
            </option>
          ))}
        </select>
        <select
          aria-label={catalog.platformFilter}
          value={platform}
          onChange={(e) => {
            setPlatform(e.target.value)
            setPage(0)
          }}
        >
          <option value="">{catalog.platformsAll}</option>
          {platforms.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <select
          aria-label={catalog.coverageFilter}
          disabled={!['active', 'all'].includes(lifecycle)}
          value={coverage}
          onChange={(e) => {
            setCoverage(e.target.value)
            setPage(0)
          }}
        >
          <option value="">{catalog.coverageAll}</option>
          {['NOT_TESTED', 'DETECTED', 'OBSERVED_NOT_ALERTED', 'NO_TELEMETRY', 'INCONCLUSIVE'].map(
            (k) => (
              <option key={k} value={k}>
                {k === 'NOT_TESTED'
                  ? catalog.notEvaluated
                  : k === 'DETECTED'
                    ? catalog.detected
                    : k === 'OBSERVED_NOT_ALERTED'
                      ? catalog.observedNotAlerted
                      : k === 'NO_TELEMETRY'
                        ? catalog.noTelemetry
                        : catalog.inconclusive}
              </option>
            ),
          )}
        </select>
        <div className="segmented">
          <button
            aria-label={catalog.matrixView}
            aria-pressed={view === 'matrix'}
            onClick={() => setView('matrix')}
            className={view === 'matrix' ? 'selected' : ''}
          >
            <Grid2X2 size={17} />
          </button>
          <button
            aria-label={catalog.tableView}
            aria-pressed={view === 'table'}
            onClick={() => setView('table')}
            className={view === 'table' ? 'selected' : ''}
          >
            <List size={17} />
          </button>
        </div>
      </div>
      <div className="matrix-description">
        <span role="status">{countMessage('filteredTechniques', filtered.length)}</span>
        <div className="chart-legend">
          <span>
            <i className="legend-dot detection" />
            {catalog.detected}
          </span>
          <span>
            <i className="legend-dot amber" />
            {catalog.observedNotAlerted}
          </span>
          <span>
            <i className="legend-dot blue" />
            {catalog.noTelemetry}
          </span>
          <span>
            <i className="legend-dot muted" />
            {catalog.notEvaluated}
          </span>
        </div>
      </div>
      {!filtered.length ? (
        <Empty title={catalog.noMatchingTechniques} />
      ) : view === 'matrix' ? (
        <div className="attack-matrix" role="region" aria-label={catalog.matrixRegion} tabIndex={0}>
          {tacticOrder
            .filter((t) => !tactic || t === tactic)
            .map((t) => (
              <div className="tactic-column" key={t}>
                <header>
                  <strong>{tactics[t] ?? t}</strong>
                  <small>
                    {countMessage(
                      'techniques',
                      filtered.filter((technique) => technique.tactics.includes(t)).length,
                    )}
                  </small>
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
                      <small>
                        {tech.coverage_applicable
                          ? statusLabel(tech.coverage)
                          : catalog.coverageNotApplicable}
                      </small>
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
          <TableScroll label={catalog.matrixTitle}>
            <thead>
              <tr>
                <th scope="col">{messages.common.id}</th>
                <th scope="col">{catalog.technique}</th>
                <th scope="col">{catalog.tactics}</th>
                <th scope="col">{catalog.coverage}</th>
                <th scope="col">{catalog.catalogStatus}</th>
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
                  <td className="muted-text">{t.tactics.map((t) => tactics[t] ?? t).join(', ')}</td>
                  <td>
                    {t.coverage_applicable ? (
                      <Badge value={t.coverage} />
                    ) : (
                      <span className="muted-text">{catalog.coverageNotApplicable}</span>
                    )}
                  </td>
                  <td>{lifecycleLabels[t.catalog_status]}</td>
                </tr>
              ))}
            </tbody>
          </TableScroll>
          <div className="pagination">
            <button className="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
              {messages.common.previous}
            </button>
            <span>
              {messages.common.pageOf(number(page + 1), number(Math.ceil(filtered.length / 25)))}
            </span>
            <button
              className="button"
              disabled={(page + 1) * 25 >= filtered.length}
              onClick={() => setPage(page + 1)}
            >
              {messages.common.next}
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
      <p className="scope-note">{catalog.catalogSource}</p>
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
        <Failure error={new Error(catalog.contextChanged)} />
      ) : (
        data.data && (
          <>
            <h2>{data.data.name}</h2>
            <p className="muted-text">
              {catalog.dataset(data.data.platforms.join(' · '), data.data.dataset_version)}
            </p>
            <p className="muted-text">
              {catalog.status(lifecycleLabels[data.data.catalog_status])}
            </p>
            {data.data.catalog_status !== 'active' && (
              <div className="notice warning">{catalog.notEligible}</div>
            )}
            <p className="technique-description">{data.data.description}</p>
            <a className="text-link" href={data.data.reference} target="_blank" rel="noreferrer">
              {catalog.officialReference} <ExternalLink size={15} />
            </a>
            <TechniqueContext
              context={data.data.catalog_context}
              observations={data.data.observed_telemetry}
              mode={mode}
              onNavigate={onNavigate}
            />
            <h3>
              {data.data.catalog_status === 'active'
                ? catalog.availableTests
                : catalog.associatedTests}
            </h3>
            {data.data.tests.length ? (
              data.data.tests.map((t) => (
                <div className="detail-row" key={t.id}>
                  <FlaskConical size={17} />
                  <span>{t.name}</span>
                  <span className="subtle-tag">
                    {t.available_for_new_scope === false
                      ? catalog.unavailableReference
                      : t.execution_kind === 'demo'
                        ? labels.synthetic
                        : catalog.separateLinuxAuthorization}
                  </span>
                </div>
              ))
            ) : (
              <p className="muted-text">{catalog.noImplementedTest}</p>
            )}
            <h3>{catalog.linkedRules}</h3>
            {data.data.planned_rule_links?.length ? (
              data.data.planned_rule_links.map((link) => (
                <div className="detail-row" key={link.id}>
                  <span>
                    {catalog.plannedRule(link.current_rule_title, link.rule_version, link.test_id)}
                  </span>
                  <span className="subtle-tag">
                    {link.review_required ? catalog.reviewRequired : catalog.rulePlanning}
                  </span>
                </div>
              ))
            ) : (
              <p className="muted-text">{catalog.noReviewedLinks}</p>
            )}
            <p className="muted-text">
              {catalog.linkLimit} <Go to="rules">{catalog.reviewRules}</Go>
            </p>
            <h3>
              {catalog.coverageHistory(mode === 'demo' ? catalog.syntheticDemo : catalog.realLinux)}
            </h3>
            {data.data.coverage_history.length ? (
              data.data.coverage_history.map((h, i) => (
                <div className="detail-row" key={i}>
                  <span>
                    {date(h.created_at)}
                    <small className="catalog-history-meta">
                      {h.catalog_scope_recorded
                        ? catalog.catalogRelease(
                            h.catalog_version ?? messages.common.unavailable,
                            h.catalog_release_id?.slice(0, 12) ?? messages.common.unavailable,
                          )
                        : catalog.unrecordedCatalog}
                    </small>
                  </span>
                  <Badge value={h.outcome} />
                  <Go to={`executions/${h.run_id}`}>{catalog.evidence}</Go>
                </div>
              ))
            ) : (
              <p className="muted-text">{catalog.notYetEvaluated}</p>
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
        eyebrow={catalog.libraryEyebrow}
        title={catalog.libraryTitle}
        description={catalog.libraryDescription}
      />
      <div className="toolbar" role="group" aria-label={catalog.libraryKind}>
        <button
          className="button"
          aria-pressed={tab === 'allowlist'}
          onClick={() => setTab('allowlist')}
        >
          {catalog.allowlist}
        </button>
        <button className="button" aria-pressed={tab === 'atomic'} onClick={() => setTab('atomic')}>
          {catalog.atomicMetadata}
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
            aria-label={catalog.searchSimulation}
            placeholder={catalog.simulationPlaceholder}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <span className="subtle-tag">{countMessage('testsAvailable', tests.length)}</span>
      </div>
      <div className="test-grid">
        {tests.map((t) => (
          <Panel key={t.id} className="test-card">
            <div className="test-top">
              <span className="test-icon">
                <FlaskConical size={22} />
              </span>
              <span className="subtle-tag">
                {catalog.testVersion(
                  t.execution_kind === 'demo' ? catalog.demo : catalog.realPlatform(t.platform),
                  t.version,
                )}
              </span>
            </div>
            <h2>{t.name}</h2>
            <p>{t.description}</p>
            <div className="test-tags">
              <span className="technique-tag">{t.technique_id ?? catalog.noAttackMapping}</span>
              <span className="subtle-tag">{t.platform}</span>
              {t.catalog_mapping_status &&
                t.catalog_mapping_status !== 'active' &&
                t.catalog_mapping_status !== 'unmapped' && (
                  <span className="subtle-tag">{lifecycleLabels[t.catalog_mapping_status]}</span>
                )}
            </div>
            <dl>
              <dt>{catalog.prerequisites}</dt>
              <dd>{t.prerequisites}</dd>
              <dt>{catalog.cleanup}</dt>
              <dd>{t.cleanup}</dd>
              <dt>
                {t.execution_kind === 'demo' ? catalog.demoScenario : catalog.defensiveValidation}
              </dt>
              <dd>
                {t.execution_kind === 'demo' ? (
                  <Badge value={t.demo_outcome} />
                ) : (
                  catalog.siemUnavailable
                )}
              </dd>
            </dl>
            <div className="test-footer">
              <ShieldCheck size={16} />{' '}
              {t.available_for_new_scope === false && t.approved
                ? catalog.reviewAttackReference
                : t.approved
                  ? t.execution_kind === 'demo'
                    ? catalog.demoAllowlist
                    : catalog.realAllowlist
                  : catalog.notApproved}
            </div>
          </Panel>
        ))}
      </div>
      {!tests.length && <Empty title={catalog.noMatchingSimulations} />}
      <div className="notice">{catalog.atomicExecutionLimit}</div>
    </>
  )
}
