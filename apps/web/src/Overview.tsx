import { countMessage, number, percent, translate } from './i18n'
import { lazy, Suspense } from 'react'
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CircleDot,
  FlaskConical,
  Grid2X2,
  Plus,
  Radio,
  ShieldCheck,
  Target,
} from 'lucide-react'
import {
  Badge,
  date,
  Empty,
  Failure,
  Go,
  Loading,
  navigate,
  PageHeading,
  Panel,
  TableScroll,
  useData,
} from './lib'
import type { Campaign, Connectors, Coverage, Page, Run, User } from './types'
const TrendChart = lazy(() => import('./TrendChart'))

export default function Overview({ user }: { user: User }) {
  const coverage = useData<Coverage>('/coverage', 5000),
    runs = useData<Page<Run>>('/executions?mode=demo&limit=6', 3000),
    campaigns = useData<Page<Campaign>>('/campaigns?limit=1000'),
    connectors = useData<Connectors>('/connectors', 5000)
  if (coverage.isLoading) return <Loading />
  if (coverage.error) return <Failure error={coverage.error} />
  const c = coverage.data!
  return (
    <>
      <PageHeading
        eyebrow={translate('centreOfOperations')}
        title={translate('overview')}
        description={translate('demoScopeSimulationsAndSyntheticEvidenceWithIndicators')}
        action={
          user.role !== 'viewer' && (
            <button className="button primary" onClick={() => navigate('campaigns/new')}>
              <Plus size={17} />
              {translate('newCampaign')}
            </button>
          )
        }
      />
      <div className="overview-banner">
        <div className="banner-icon">
          <FlaskConical size={24} />
        </div>
        <div>
          <strong>
            {translate('demoLab')} <span className="subtle-tag">{translate('syntheticData')}</span>
          </strong>
          <p>{translate('exploreTheValidationCycleTheResultsOfThis')}</p>
        </div>
        <a href="#tests">
          {translate('exploreTests')} <ArrowUpRight size={17} />
        </a>
      </div>
      <div className="stats-grid">
        <Metric
          label={translate('techniquesEvaluatedInThisRelease')}
          value={c.evaluated_techniques ?? '—'}
          icon={<Grid2X2 size={18} />}
          detail={
            c.catalogued_techniques === null
              ? translate('currentCatalogUnavailable')
              : countMessage('outOfActiveTechniques', c.catalogued_techniques)
          }
        />
        <Metric
          label={translate('executionsRequested')}
          value={c.total_runs}
          icon={<Activity size={18} />}
          detail={countMessage('completedTests', c.completed_tests)}
        />
        <Metric
          label={translate('simulationsDetected')}
          value={c.outcomes.DETECTED ?? 0}
          icon={<ShieldCheck size={18} />}
          detail={countMessage('validTestsInScope', c.valid_tests)}
        />
        <Metric
          label={translate('detectionRateInScope')}
          value={c.detected_percentage === null ? '—' : percent(c.detected_percentage)}
          icon={<Target size={18} />}
          detail={translate('syntheticDataExplicitDenominator')}
        />
      </div>
      <div className="dashboard-grid">
        <Panel
          title={translate('developmentOfDetections')}
          subtitle={translate('resultsPerExecutionCompletedSyntheticData')}
          action={<Go to="coverage">{translate('seeCoverage')}</Go>}
        >
          <div className="chart-legend">
            <span>
              <i className="legend-dot detection" />
              {translate('detected')}
            </span>
            <span>
              <i className="legend-dot muted" />
              {translate('evaluated')}
            </span>
          </div>
          {c.trend.length ? (
            <Suspense fallback={<Loading />}>
              <TrendChart trend={c.trend} />
            </Suspense>
          ) : (
            <Empty title={translate('evolutionBeginsInTheFirstCampaign')}>
              {translate('completeAnExecutionToVisualizeTheDetectionTrend')}
            </Empty>
          )}
        </Panel>
        <Panel
          title={translate('validationResults')}
          subtitle={translate('distributionOfCompletedTests')}
        >
          <OutcomeSummary outcomes={c.outcomes} />
          <div className="panel-footnote">{translate('onlyTestsCompletedNoWarningIsProvenTo')}</div>
        </Panel>
      </div>
      <Panel
        title={translate('lastExecutions')}
        subtitle={translate('trackableValidationHistory')}
        action={<Go to="executions">{translate('viewAll')}</Go>}
      >
        {runs.error ? (
          <Failure error={runs.error} />
        ) : runs.isLoading ? (
          <Loading />
        ) : runs.data?.items.length ? (
          <TableScroll label={translate('lastExecutions')}>
            <thead>
              <tr>
                <th scope="col">{translate('campaignImplementation')}</th>
                <th scope="col">{translate('mode')}</th>
                <th scope="col">{translate('status')}</th>
                <th scope="col">{translate('requestedIn')}</th>
                <th scope="col">{translate('actions')}</th>
              </tr>
            </thead>
            <tbody>
              {runs.data.items.map((r) => (
                <tr key={r.id}>
                  <td>
                    <a href={`#executions/${r.id}`} className="table-title">
                      {campaigns.data?.items.find((x) => x.id === r.campaign_id)?.name ??
                        translate('campaign')}
                      <small>{r.id.slice(0, 8)}</small>
                    </a>
                  </td>
                  <td>
                    <span className="subtle-tag">{translate('demoLab')}</span>
                  </td>
                  <td>
                    <Badge value={r.state} />
                  </td>
                  <td className="muted-text">{date(r.created_at)}</td>
                  <td>
                    <Go to={`executions/${r.id}`}>{translate('details')}</Go>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableScroll>
        ) : (
          <Empty title={translate('noExecutionsHere')}>
            {translate('createACampaignReviewTheScopeAndAuthorize')}
          </Empty>
        )}
      </Panel>
      <div className="dashboard-grid lower">
        <Panel
          title={translate('integrationHealth')}
          subtitle={translate('realConditionOfConfiguredComponents')}
        >
          {connectors.error ? (
            <Failure error={connectors.error} />
          ) : connectors.isLoading ? (
            <Loading />
          ) : (
            <div className="connector-list">
              {connectors.data?.items.map((x) => (
                <div key={x.id}>
                  <span className="connector-icon">
                    {x.id === 'demo' ? <FlaskConical size={20} /> : <Radio size={20} />}
                  </span>
                  <div>
                    <strong>{x.name}</strong>
                    <small>{x.description}</small>
                  </div>
                  <Badge value={x.status} />
                </div>
              ))}
            </div>
          )}
        </Panel>
        <Panel
          title={translate('executionWorker')}
          subtitle={translate('durableQueueNoPostgresql')}
        >
          {connectors.error ? (
            <Failure error={connectors.error} />
          ) : connectors.isLoading ? (
            <Loading />
          ) : (
            <div className="worker-info">
              <span className={`worker-orb ${connectors.data?.worker_online ? 'online' : ''}`}>
                <Activity size={23} />
              </span>
              <div>
                <strong>
                  {connectors.data?.worker_online
                    ? translate('newWorkerHeartbeat')
                    : translate('workerWithoutRecentHeartbeat')}
                </strong>
                <p>
                  {connectors.data?.worker_online
                    ? translate('theHeartbeatInformsThePresenceOfTheProcess')
                    : translate('theHeartbeatIsMissingOrReadingRedisFailed')}
                </p>
              </div>
            </div>
          )}
          <div className="panel-footnote">
            {translate('demoSchedulesRequireAdministrativeApprovalWithValidityAnd')}
            {user.role !== 'viewer' && (
              <p>
                <Go to="operations">{translate('openOperationalDiagnosis')}</Go>
              </p>
            )}
          </div>
        </Panel>
      </div>
      <Panel
        title={translate('yourNextStep')}
        subtitle={translate('aFlowFromHypothesisToEvidence')}
        className="workflow-panel"
      >
        <div className="workflow-steps">
          {[
            {
              to: 'tests',
              number: '01',
              icon: BookOpen,
              title: translate('chooseBehavior'),
              text: translate('seeTheTestsAndTheirPrerequisites'),
            },
            {
              to: 'campaigns',
              number: '02',
              icon: Target,
              title: translate('setACampaign'),
              text: translate('reviewTheLabAssetsAndScope'),
            },
            {
              to: 'reports',
              number: '03',
              icon: ShieldCheck,
              title: translate('examineTheEvidence'),
              text: translate('connectResultsToRecordedObservations'),
            },
          ].map((step) => (
            <a key={step.number} href={`#${step.to}`}>
              <span className="step-number">{step.number}</span>
              <step.icon size={20} />
              <strong>{step.title}</strong>
              <p>{step.text}</p>
              <ArrowRight size={16} />
            </a>
          ))}
        </div>
      </Panel>
      <p className="scope-note">
        <CircleDot size={14} />
        {c.denominator}. {c.limitation}
      </p>
    </>
  )
}

const outcomeColors: Record<string, string> = {
  DETECTED: 'var(--detection)',
  OBSERVED_NOT_ALERTED: 'var(--warning)',
  NO_TELEMETRY: 'var(--defensive)',
  INCONCLUSIVE: 'var(--purple)',
  EXECUTION_FAILED: 'var(--offensive)',
}

export function OutcomeSummary({ outcomes }: { outcomes: Record<string, number> }) {
  const keys = [...new Set([...Object.keys(outcomeColors).slice(0, 4), ...Object.keys(outcomes)])]
  const total = keys.reduce((sum, key) => sum + (outcomes[key] ?? 0), 0)
  let cursor = 0
  const stops = keys.map((key) => {
    const start = cursor
    cursor += total ? ((outcomes[key] ?? 0) / total) * 100 : 0
    return `${outcomeColors[key] ?? 'var(--frost)'} ${start}% ${cursor}%`
  })
  return (
    <>
      <div className="outcome-summary">
        <div
          className="outcome-ring"
          aria-hidden="true"
          style={{ background: total ? `conic-gradient(${stops.join(',')})` : 'var(--steel)' }}
        >
          <div>
            <strong>{number(total)}</strong>
            <span>{translate('completed')}</span>
          </div>
        </div>
        <p>
          {translate('resultsInScope')}
          <strong>{translate('demoLab')}</strong>
          <span>{translate('syntheticSimulation')}</span>
        </p>
      </div>
      <div className="outcome-list">
        {keys
          .filter((key) => key !== 'EXECUTION_FAILED' || outcomes[key])
          .map((key) => (
            <div key={key}>
              <Badge value={key} />
              <strong>{number(outcomes[key] ?? 0)}</strong>
            </div>
          ))}
      </div>
    </>
  )
}

function Metric({
  label,
  value,
  icon,
  detail,
}: {
  label: string
  value: string | number
  icon: React.ReactNode
  detail: string
}) {
  return (
    <div className="metric">
      <div>
        <span>{label}</span>
        {icon}
      </div>
      <strong>{typeof value === 'number' ? number(value) : value}</strong>
      <p>{detail}</p>
    </div>
  )
}
