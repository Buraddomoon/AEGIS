import { countMessage, number, translate } from './i18n'
import { useState } from 'react'
import { CoverageFilters, useCoverageFilters } from './CoverageFilters'
import { InvestigationAssistance } from './InvestigationAssistance'
import { Recommendations } from './Recommendations'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock3,
  Download,
  FileJson,
  Filter,
  Layers,
  Play,
  Plus,
  Repeat2,
  ShieldCheck,
  Square,
  XCircle,
} from 'lucide-react'
import {
  api,
  Badge,
  date,
  downloadReport,
  Empty,
  Failure,
  Go,
  labels,
  Loading,
  Modal,
  navigate,
  PageHeading,
  Panel,
  TableScroll,
  Submit,
  terminal,
  useAction,
  useData,
} from './lib'
import type { Asset, Campaign, EventRecord, Lab, Page, Run, RunDetail, Test, User } from './types'

export function Campaigns({ user }: { user: User }) {
  const labs = useData<Page<Lab>>('/labs'),
    data = useData<Page<Campaign>>('/campaigns?limit=1000'),
    [creating, setCreating] = useState(location.hash.includes('/new')),
    { busy, run } = useAction()
  const request = (id: string) =>
    run(async () => {
      const r = await api<Run>(`/campaigns/${id}/runs`, {
        method: 'POST',
        body: JSON.stringify({ idempotency_key: crypto.randomUUID().replaceAll('-', '') }),
      })
      navigate(`executions/${r.id}`)
    }, translate('requestCreatedReviewTheScopeBeforeApproving'))
  return (
    <>
      <PageHeading
        eyebrow={translate('planAndValidate')}
        title={translate('campaigns')}
        description={translate('organizeSimulationsInAReproducibleAndExplicitlyApproved')}
        action={
          user.role !== 'viewer' && (
            <button className="button primary" onClick={() => setCreating(true)}>
              <Plus size={17} />
              {translate('newCampaign')}
            </button>
          )
        }
      />
      {data.isLoading ? (
        <Loading />
      ) : data.error ? (
        <Failure error={data.error} />
      ) : data.data?.items.length ? (
        <div className="campaign-grid">
          {data.data.items.map((c) => (
            <Panel className="campaign-card" key={c.id}>
              <div className="test-top">
                <span className="test-icon">
                  <Layers size={23} />
                </span>
                <span className="subtle-tag">
                  {(
                    {
                      linux: translate('realLinuxDisplay'),
                      windows: translate('realWindows'),
                      demo: translate('demoLab'),
                    } as Record<string, string>
                  )[labs.data?.items.find((l) => l.id === c.laboratory_id)?.kind ?? ''] ??
                    translate('laboratory')}
                </span>
              </div>
              <h2>{c.name}</h2>
              <p>{c.objective}</p>
              <div className="campaign-meta">
                <span>{countMessage('simulations', c.test_ids.length)}</span>
                <span>{date(c.created_at)}</span>
              </div>
              <div className="campaign-actions">
                <Go to={`executions?campaign=${c.id}`}>{translate('history')}</Go>
                {user.role !== 'viewer' && (
                  <button className="button" disabled={busy} onClick={() => void request(c.id)}>
                    <Play size={15} />
                    {translate('requestExecution')}
                  </button>
                )}
              </div>
            </Panel>
          ))}
        </div>
      ) : (
        <Panel>
          <Empty title={translate('yourNextValidationStartsHere')}>
            {translate('createACampaignAndSelectDemoLabSimulations')}
          </Empty>
        </Panel>
      )}
      {creating && <CampaignForm onClose={() => setCreating(false)} />}
    </>
  )
}

function CampaignForm({ onClose }: { onClose: () => void }) {
  const labs = useData<Page<Lab>>('/labs'),
    tests = useData<Page<Test>>('/tests'),
    [name, setName] = useState(''),
    [objective, setObjective] = useState(''),
    [lab, setLab] = useState(''),
    [assetId, setAssetId] = useState(''),
    assets = useData<Page<Asset>>(
      `/assets${lab ? '?laboratory_id=' + encodeURIComponent(lab) : ''}`,
    ),
    [selected, setSelected] = useState<string[]>([]),
    { busy, run } = useAction()
  return (
    <Modal title={translate('newCampaign')} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            await api('/campaigns', {
              method: 'POST',
              body: JSON.stringify({
                name,
                objective,
                laboratory_id: lab,
                asset_id: assetId || null,
                test_ids: selected,
              }),
            })
            onClose()
            navigate('campaigns')
          }, translate('campaignCreatedRequestAnExecutionToStartRevision'))
        }}
      >
        <label>
          {translate('campaignName')}
          <input
            required
            minLength={3}
            maxLength={160}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={translate('endpointDetectionValidation')}
          />
        </label>
        <label>
          {translate('objective')}
          <textarea
            required
            minLength={5}
            maxLength={4000}
            value={objective}
            onChange={(e) => setObjective(e.target.value)}
            placeholder={translate('describeWhatWillBeEvaluatedAndTheScope')}
          />
        </label>
        <label>
          {translate('laboratory')}
          <select
            required
            value={lab}
            onChange={(e) => {
              setLab(e.target.value)
              setAssetId('')
              setSelected([])
            }}
          >
            <option value="">{translate('selectTheEnvironment')}</option>
            {labs.data?.items
              .filter((l) => l.authorized)
              .map((l) => (
                <option value={l.id} key={l.id}>
                  {l.name} {translate('version')} {l.environment_version} ·{' '}
                  {l.synthetic ? translate('synthetic5') : 'real'}
                </option>
              ))}
          </select>
        </label>
        <label>
          {translate('assetsAuthorised')}
          <select
            required
            value={assetId}
            onChange={(event) => {
              setAssetId(event.target.value)
              setSelected([])
            }}
          >
            <option value="">{translate('selectTheLabAsset')}</option>
            {assets.data?.items
              .filter(
                (asset) =>
                  asset.laboratory_id === lab &&
                  asset.authorized &&
                  asset.available_test_ids.length > 0,
              )
              .map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.name} · {asset.platform} ·{' '}
                  {asset.synthetic ? translate('synthetic5') : 'real'}
                </option>
              ))}
          </select>
        </label>
        {assets.error && <Failure error={assets.error} />}
        <fieldset>
          <legend>{translate('scopeSimulations')}</legend>
          {tests.data?.items
            .filter(
              (t) =>
                (assets.data?.items
                  .find((asset) => asset.id === assetId && asset.laboratory_id === lab)
                  ?.available_test_ids.includes(t.id) ??
                  false) &&
                t.approved &&
                t.available_for_new_scope !== false &&
                t.execution_kind ===
                  (
                    { linux: 'linux_marker', windows: 'windows_marker', demo: 'demo' } as Record<
                      string,
                      string
                    >
                  )[labs.data?.items.find((l) => l.id === lab)?.kind ?? ''],
            )
            .map((t) => (
              <label className="checkbox-label" key={t.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(t.id)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked ? [...selected, t.id] : selected.filter((x) => x !== t.id),
                    )
                  }
                />
                <span>
                  {t.name}
                  <small>
                    {t.technique_id ?? translate('noAttackMapping')} ·{' '}
                    {t.execution_kind === 'demo'
                      ? translate('synthetic5')
                      : translate('realEffectInLaboratory')}
                  </small>
                </span>
              </label>
            ))}
        </fieldset>
        {(labs.error || tests.error) && <Failure error={(labs.error || tests.error)!} />}
        <p className="muted-text">{translate('theScopeOfTheCampaignIsImmutableEach')}</p>
        <div className="form-actions">
          <button type="button" className="button" onClick={onClose}>
            {translate('cancel')}
          </button>
          <button className="button primary" type="submit" disabled={busy || !selected.length}>
            {translate('createCampaign')}
            <ArrowRight size={16} />
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function Executions() {
  const campaign = new URLSearchParams(location.hash.split('?')[1] ?? '').get('campaign'),
    [filter, setFilter] = useState(''),
    [mode, setMode] = useState(''),
    [page, setPage] = useState(0)
  const data = useData<Page<Run>>(
      `/executions?limit=25&offset=${page * 25}${mode ? `&mode=${mode}` : ''}${filter ? `&state=${filter}` : ''}${campaign ? `&campaign_id=${campaign}` : ''}`,
      2500,
    ),
    campaigns = useData<Page<Campaign>>('/campaigns?limit=1000')
  return (
    <>
      <PageHeading
        eyebrow={translate('rastreabilityOfPoint')}
        title={translate('executions')}
        description={translate('followStatesValidationDecisionsOriginalEventsAndCleaning')}
      />
      <div className="toolbar">
        <Filter size={17} />
        <select
          aria-label={translate('executionMode')}
          value={mode}
          onChange={(e) => {
            setMode(e.target.value)
            setPage(0)
          }}
        >
          <option value="">{translate('allModes')}</option>
          <option value="demo">{translate('syntheticDemo2')}</option>
          <option value="linux">{translate('realLinuxDisplay')}</option>
          <option value="windows">{translate('realWindows')}</option>
        </select>
        <select
          aria-label={translate('filterStatus')}
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value)
            setPage(0)
          }}
        >
          <option value="">{translate('allStates')}</option>
          {['PENDING_APPROVAL', 'QUEUED', 'RUNNING', ...terminal].map((s) => (
            <option value={s} key={s}>
              {labels[s]}
            </option>
          ))}
        </select>
        {campaign && (
          <a href="#executions" className="text-link">
            {translate('removeCampaignFilter')}
          </a>
        )}
      </div>
      <Panel>
        {data.isLoading ? (
          <Loading />
        ) : data.error ? (
          <Failure error={data.error} />
        ) : data.data?.items.length ? (
          <>
            <TableScroll label={translate('executions')}>
              <thead>
                <tr>
                  <th scope="col">{translate('campaignImplementation')}</th>
                  <th scope="col">{translate('status')}</th>
                  <th scope="col">{translate('start')}</th>
                  <th scope="col">{translate('conclusion2')}</th>
                  <th scope="col">{translate('actions')}</th>
                </tr>
              </thead>
              <tbody>
                {data.data.items.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <a href={`#executions/${r.id}`} className="table-title">
                        {campaigns.data?.items.find((c) => c.id === r.campaign_id)?.name ??
                          'Campanha'}
                        <small>
                          {r.id.slice(0, 8)} ·{' '}
                          {r.synthetic
                            ? translate('synthetic5')
                            : r.scope.mode === 'windows'
                              ? translate('realWindows')
                              : translate('realLinuxDisplay')}
                        </small>
                      </a>
                    </td>
                    <td>
                      <Badge value={r.state} />
                    </td>
                    <td>{date(r.started_at)}</td>
                    <td>{date(r.ended_at)}</td>
                    <td>
                      <Go to={`executions/${r.id}`}>{translate('details')}</Go>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableScroll>
            <div className="pagination">
              <button className="button" disabled={!page} onClick={() => setPage(page - 1)}>
                {translate('previous')}
              </button>
              <span>
                {countMessage('executions', data.data.total)} · {translate('page2')}{' '}
                {number(page + 1)}
              </span>
              <button
                className="button"
                disabled={(page + 1) * 25 >= data.data.total}
                onClick={() => setPage(page + 1)}
              >
                {translate('next')}
              </button>
            </div>
          </>
        ) : (
          <Empty title={translate('noExecutionInTheCurrentFilter')} />
        )}
      </Panel>
    </>
  )
}

export function ExecutionDetail({ id, user }: { id: string; user: User }) {
  const data = useData<RunDetail>(`/executions/${id}`, 1500),
    [review, setReview] = useState(false),
    [event, setEvent] = useState<EventRecord | null>(null),
    { busy, run } = useAction()
  if (data.isLoading) return <Loading />
  if (data.error) return <Failure error={data.error} />
  const r = data.data!,
    active = !terminal.includes(r.state),
    pending = r.state === 'PENDING_APPROVAL'
  const repeat = () =>
    run(async () => {
      const next = await api<Run>(`/campaigns/${r.campaign_id}/runs`, {
        method: 'POST',
        body: JSON.stringify({ idempotency_key: crypto.randomUUID().replaceAll('-', '') }),
      })
      navigate(`executions/${next.id}`)
    }, translate('newRequestCreatedPreviousApprovalIsNotReused'))
  return (
    <>
      <a href="#executions" className="back-link">
        <ArrowLeft size={15} />
        {translate('allExecutions')}
      </a>
      <PageHeading
        eyebrow={translate(
          'implementation',
          r.id.slice(0, 8).toUpperCase(),
          r.synthetic ? translate('syntheticDataDisplay') : translate('realLinuxDisplay'),
        )}
        title={r.campaign_name}
        description={r.objective}
        action={<Badge value={r.state} />}
      />
      {r.schedule_id && (
        <div className="notice">
          <Clock3 size={18} />
          <span>
            {translate('autoExecutionAuthorized')}{' '}
            <Go to={`schedules/${r.schedule_id}`}>{translate('sourcePlan')}</Go>{' '}
            {translate('authorisation2')} {r.approval?.schedule_authorization_id?.slice(0, 8)}{' '}
            {translate('occurrence')} {r.schedule_occurrence?.id.slice(0, 8)}.
          </span>
        </div>
      )}
      <div className="execution-toolbar">
        {user.role === 'administrator' &&
          pending &&
          !r.approval &&
          (r.synthetic || user.id !== r.requested_by) && (
            <button className="button primary" disabled={busy} onClick={() => setReview(true)}>
              <ShieldCheck size={17} />
              {translate('reviewAndApprove')}
            </button>
          )}
        {user.role !== 'viewer' && pending && r.approval && (
          <button
            className="button primary"
            disabled={busy}
            onClick={() =>
              void run(
                () =>
                  api(`/executions/${id}/start`, {
                    method: 'POST',
                    body: JSON.stringify({ confirm: true }),
                  }),
                translate('executionSentToTheWorker'),
              )
            }
          >
            <Play size={17} />
            {translate('confirmAndStart')}
          </button>
        )}
        {user.role !== 'viewer' && active && (
          <button
            className="button"
            disabled={busy}
            onClick={() =>
              void run(
                () => api(`/executions/${id}/cancel`, { method: 'POST' }),
                translate('cancellationRequestedFollowTheCleanup'),
              )
            }
          >
            <Square size={15} />
            {translate('cancelExecution')}
          </button>
        )}
        {user.role === 'administrator' && pending && (
          <button
            className="button quiet"
            disabled={busy}
            onClick={() =>
              void run(
                () => api(`/executions/${id}/reject`, { method: 'POST' }),
                translate('requestRejected'),
              )
            }
          >
            <XCircle size={16} />
            {translate('reject')}
          </button>
        )}
        {user.role !== 'viewer' && !active && (
          <button className="button" disabled={busy} onClick={() => void repeat()}>
            <Repeat2 size={16} />
            {translate('repeatCampaign')}
          </button>
        )}
        <button
          className="button"
          disabled={busy}
          onClick={() =>
            void run(() => downloadReport(id, 'html'), translate('reportHtmlExported'))
          }
        >
          <Download size={16} />
          {translate('exportHtml')}
        </button>
        <button
          className="button quiet"
          disabled={busy}
          onClick={() => void run(() => downloadReport(id, 'pdf'), translate('reportPdfExported'))}
        >
          <Download size={16} />
          {translate('exportPdf')}
        </button>
        <button
          className="button quiet"
          disabled={busy}
          onClick={() =>
            void run(() => downloadReport(id, 'json'), translate('reportJsonExported'))
          }
        >
          <FileJson size={16} />
          {translate('json')}
        </button>
      </div>
      {r.error && (
        <div className="notice danger" role="alert">
          {r.error}
        </div>
      )}
      {!r.synthetic && (
        <div className="notice warning">
          {translate('realEffectLimitedToTheRevisedMarkerApproval')}{' '}
          {r.scope.telemetry?.provider === 'wazuh-indexer'
            ? translate('collectionWazuhProvidedInScopeCheckOutAttempts')
            : r.scope.telemetry?.provider === 'windows-security'
              ? translate('auditWindowsSecurityNativeTelemetryNoSourceOf')
              : r.scope.telemetry?.provider === 'elastic-security'
                ? translate('collectElasticSecurityPredictedInScopeCheckFor')
                : translate('siemNotConsulted')}
        </div>
      )}
      {pending && (
        <div className="notice">
          <ShieldCheck size={19} />
          {r.approval
            ? translate(
                'approvalRegisteredUpToMaximumDurationSConfirm',
                date(r.approval.expires_at),
                r.approval.max_duration_seconds,
              )
            : translate('waitingForExplicitScopeReviewByAnAdministrator')}
        </div>
      )}
      <div className="run-meta">
        <div>
          <small>{translate('environment')}</small>
          <strong>
            {r.synthetic
              ? translate('demoLab')
              : r.scope.mode === 'windows'
                ? translate('realWindows')
                : translate('realLinuxDisplay')}{' '}
            · v{r.scope.environment_version}
          </strong>
        </div>
        <div>
          <small>{translate('solicitation')}</small>
          <strong>{date(r.created_at)}</strong>
        </div>
        <div>
          <small>{translate('starting')}</small>
          <strong>{date(r.started_at)}</strong>
        </div>
        <div>
          <small>{translate('conclusion')}</small>
          <strong>{date(r.ended_at)}</strong>
        </div>
      </div>
      <Panel
        title={translate('resultsAndEvidence')}
        subtitle={translate('openEventsToInspectSourceRuleOriginalContent')}
      >
        <div className="execution-results">
          {r.executions.map((e) => (
            <article className="result-card" key={e.id}>
              <div className="result-title">
                <div>
                  <strong>
                    {r.scope.test_definitions.find((t) => t.id === e.test_id)?.name ?? e.test_id}
                  </strong>
                  <small>
                    {e.test_id} {translate('marker')} {e.marker}
                  </small>
                </div>
                <Badge value={e.result?.outcome ?? e.state} />
              </div>
              <p>{e.result?.reason ?? translate('unclassified')}</p>
              {e.result && (
                <div className="result-flags">
                  <span>
                    {translate('confirmedExecution')}{' '}
                    {e.executed ? translate('yes') : translate('no2')}
                  </span>
                  <span>
                    {translate('completeCollection')}{' '}
                    {e.result.collection_complete ? translate('yes') : translate('no2')}
                  </span>
                  <span>
                    {translate('logic')} {e.result.logic_version}
                  </span>
                </div>
              )}
              {!e.synthetic && (
                <details className="scope-details">
                  <summary>{translate('executorAndCleanupProofsAreNotDefensiveEvidence')}</summary>
                  <p>{translate('executorProofsAreNotAlertHashesAllowInspecting')}</p>
                  <pre>
                    {JSON.stringify(
                      { receipt: e.runner_receipt, cleanup: e.runner_cleanup },
                      null,
                      2,
                    )}
                  </pre>
                </details>
              )}
              {e.collection && (
                <details className="scope-details">
                  <summary>
                    {translate('collectionSummary')} {e.collection.provider}
                  </summary>
                  <p>
                    {e.collection.attempts} {translate('trySWindowFulfilled')}{' '}
                    {e.collection.window_satisfied ? translate('yes') : translate('no2')}{' '}
                    {translate('fullConsultation')}{' '}
                    {e.collection.complete ? translate('yes') : translate('no2')}
                  </p>
                  <p>{e.collection.reason}</p>
                  <p>
                    {date(e.collection.started_at)} → {date(e.collection.ended_at)}
                  </p>
                </details>
              )}
              <div className="evidence-list">
                {e.events.map((ev) => (
                  <button key={ev.id} className="evidence-button" onClick={() => setEvent(ev)}>
                    <FileJson size={16} />
                    <span>
                      {ev.kind === 'alert' ? translate('alert') : translate('telemetry')} ·{' '}
                      {ev.source}
                    </span>
                    {e.evidence.some((x) => x.event_id === ev.id) && (
                      <span className="correlated">
                        <CheckCircle2 size={13} />
                        {translate('correlated')}
                      </span>
                    )}
                    <ArrowRight size={15} />
                  </button>
                ))}
              </div>
            </article>
          ))}
        </div>
      </Panel>
      {r.assistance_available && user.role !== 'viewer' && (
        <InvestigationAssistance key={r.id} run={r} onEvent={setEvent} />
      )}
      <Recommendations
        run={r}
        onEvent={setEvent}
        onRefresh={() => data.refetch({ throwOnError: true })}
      />
      <Panel
        title={translate('executionTrail')}
        subtitle={translate('transitionsValidatedAndPersistedByTheBackend')}
      >
        <div className="timeline">
          {r.steps
            .filter((s) => !s.execution_id)
            .map((s) => (
              <div key={s.id}>
                <span className="timeline-dot" />
                <div>
                  <Badge value={s.state} />
                  <p>{s.message}</p>
                </div>
                <time>{date(s.created_at)}</time>
              </div>
            ))}
        </div>
      </Panel>
      <details className="scope-details">
        <summary>{translate('inspectScopeAndApprovalFingerprint')}</summary>
        <p className="mono">
          {translate('sha')} {r.scope_hash}
        </p>
        <pre>{JSON.stringify(r.scope, null, 2)}</pre>
      </details>
      {review && <ApprovalReview detail={r} onClose={() => setReview(false)} />}{' '}
      {event && (
        <Modal
          title={event.synthetic ? translate('syntheticEvidence') : translate('defensiveEvidence')}
          onClose={() => setEvent(null)}
        >
          <dl>
            <dt>{translate('originalIdentifier')}</dt>
            <dd className="mono">{event.source_id}</dd>
            <dt>{translate('originRule')}</dt>
            <dd>
              {event.source} · {event.rule_id ?? translate('noRule')}
            </dd>
            <dt>{translate('timestamp')}</dt>
            <dd>{event.timestamp}</dd>
            <dt>{translate('payloadSha')}</dt>
            <dd className="mono">{event.sha256}</dd>
          </dl>
          <div className="notice">
            {event.synthetic ? translate('syntheticData2') : ''}
            {translate('integrityHashDoesnTEqualDigitalSignature')}
          </div>
          <pre>{JSON.stringify(event.raw, null, 2)}</pre>
        </Modal>
      )}
    </>
  )
}

function ApprovalReview({ detail: r, onClose }: { detail: RunDetail; onClose: () => void }) {
  const [confirmed, setConfirmed] = useState(false),
    [duration, setDuration] = useState(60),
    { busy, run } = useAction()
  return (
    <Modal title={translate('reviewScopeOfAuthorisation')} onClose={onClose}>
      <p>{translate('singleUseAuthorizationValidForMinutesExclusivelyFor')}</p>
      <div className="notice">
        {r.synthetic
          ? translate('demoLab')
          : r.scope.mode === 'windows'
            ? translate('realWindows')
            : translate('realLinuxDisplay')}{' '}
        {translate('environmentV')}
        {r.scope.environment_version} · {r.scope.test_definitions.length}{' '}
        {r.synthetic
          ? translate('syntheticTestsWithoutAccessToExternalEndpoints')
          : r.scope.mode === 'windows'
            ? translate('actualMarkerInNtfsFixedRunnerNativeAudit')
            : translate('realMarkerInTmpfsFixedRunnerCollectionAccording')}
      </div>
      {!r.synthetic && (
        <div className="notice">
          {r.scope.telemetry?.provider === 'wazuh-indexer'
            ? translate(
                'wazuhReadOnlyAgentExpectedRuleWaitingFor',
                r.scope.telemetry.policy?.agent_id,
                r.scope.telemetry.policy?.expected_rule,
                r.scope.telemetry.policy?.ingestion_wait_seconds,
              )
            : r.scope.telemetry?.provider === 'elastic-security'
              ? translate(
                  'elasticSecurityReadOnlySpaceHostExpectedRule',
                  r.scope.telemetry.policy?.space_id,
                  r.scope.telemetry.policy?.host_id,
                  r.scope.telemetry.policy?.expected_rule,
                  r.scope.telemetry.policy?.ingestion_wait_seconds,
                )
              : translate('noDefensiveBondResultWillBeInconclusiveAs')}
        </div>
      )}
      <ul className="scope-list">
        {r.scope.test_definitions.map((t) => (
          <li key={t.id}>
            <CheckCircle2 size={15} />
            {t.name}
            <small>
              {t.technique_id ?? translate('noAttack')} · v{t.version}
            </small>
          </li>
        ))}
      </ul>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            await api(`/executions/${r.id}/approve`, {
              method: 'POST',
              body: JSON.stringify({
                confirm_scope_hash: r.scope_hash,
                max_duration_seconds: duration,
                validity_minutes: 15,
                confirm_real_execution: !r.synthetic,
              }),
            })
            onClose()
          }, translate('scopeApprovedStartRequiresSeparateConfirmation'))
        }}
      >
        <label>
          {translate('maximumDurationSeconds')}
          <input
            type="number"
            min={10}
            max={300}
            required
            value={duration}
            onChange={(e) => setDuration(Number(e.target.value))}
          />
        </label>
        <p className="fingerprint">
          {translate('fingerprintSha')} <code>{r.scope_hash}</code>
        </p>
        <label className="checkbox-label">
          <input
            type="checkbox"
            required
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          <span>
            {r.synthetic
              ? translate('iVeReviewedAndAuthorizedThisDemonstrativeScope')
              : translate('iVeReviewedTheIdentityIsolationAndScope')}
          </span>
        </label>
        <div className="form-actions">
          <button type="button" className="button" onClick={onClose}>
            {translate('back')}
          </button>
          <Submit busy={busy}>{translate('approveScope')}</Submit>
        </div>
      </form>
    </Modal>
  )
}

export { CoveragePage } from './CoveragePage'

export function Reports() {
  const filters = useCoverageFilters(),
    [page, setPage] = useState(0),
    data = useData<Page<Run>>(`/reports?${filters.query}&limit=100&offset=${page * 100}`),
    campaigns = useData<Page<Campaign>>('/campaigns?limit=1000'),
    { busy, run } = useAction()
  return (
    <>
      <PageHeading
        eyebrow={translate('evidencesThatMayBeInspected')}
        title={translate('reports')}
        description={translate('exportResultsScopeApprovalEventsAndLimitationsIn')}
      />
      <CoverageFilters
        filters={filters}
        busy={busy}
        onApply={() => setPage(0)}
        modeLabel="Modo dos relatórios"
      />
      <Panel
        title={translate('executionsCompleted')}
        subtitle={translate('theReportIncludesExecutiveSummaryAndTechnicalDetails')}
      >
        {data.isLoading ? (
          <Loading />
        ) : data.error ? (
          <Failure error={data.error} />
        ) : data.data?.items.length ? (
          <TableScroll label={translate('implementingReports')}>
            <thead>
              <tr>
                <th scope="col">{translate('campaign')}</th>
                <th scope="col">{translate('execution')}</th>
                <th scope="col">{translate('date')}</th>
                <th scope="col">{translate('export')}</th>
              </tr>
            </thead>
            <tbody>
              {data.data.items.map((r) => (
                <tr key={r.id}>
                  <td className="table-title">
                    {campaigns.data?.items.find((c) => c.id === r.campaign_id)?.name ??
                      r.campaign_id}
                    <small>
                      {r.synthetic
                        ? translate('syntheticData3')
                        : translate('linuxRealSourcesIdentifiedInTheReport')}
                    </small>
                  </td>
                  <td>
                    <Go to={`executions/${r.id}`}>{r.id.slice(0, 8)}</Go>
                  </td>
                  <td>{date(r.ended_at)}</td>
                  <td>
                    <div className="inline-actions">
                      <button
                        className="button small"
                        disabled={busy || filters.dirty || data.isFetching}
                        onClick={() =>
                          void run(() => downloadReport(r.id, 'pdf'), translate('pdfExported'))
                        }
                      >
                        <Download size={14} />
                        {translate('pdf')}
                      </button>
                      <button
                        className="button small"
                        disabled={busy || filters.dirty || data.isFetching}
                        onClick={() =>
                          void run(() => downloadReport(r.id, 'html'), translate('htmlExported'))
                        }
                      >
                        <Download size={14} />
                        {translate('html')}
                      </button>
                      <button
                        className="button small"
                        disabled={busy || filters.dirty || data.isFetching}
                        onClick={() =>
                          void run(() => downloadReport(r.id, 'json'), translate('jsonExported'))
                        }
                      >
                        <FileJson size={14} />
                        {translate('json')}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableScroll>
        ) : (
          <Empty title={translate('noReportAvailable')}>
            {translate('theReportsShallBeAvailableAfterTheCompletion')}
          </Empty>
        )}
      </Panel>
      <div className="pagination">
        <button className="button" disabled={busy || page === 0} onClick={() => setPage(page - 1)}>
          {translate('previous')}
        </button>
        <span>
          {translate('page2')} {number(page + 1)} ·{' '}
          {countMessage('reportsInScope', data.data?.total ?? 0)}
        </span>
        <button
          className="button"
          disabled={busy || (page + 1) * 100 >= (data.data?.total ?? 0)}
          onClick={() => setPage(page + 1)}
        >
          {translate('next')}
        </button>
      </div>
      <div className="notice">
        <Go to="coverage">{translate('exportAggregateClippingOrComparisonBetweenExecutions')}</Go>
      </div>
      <div className="notice">
        <Clock3 size={18} />
        {translate('pdfIsPartOfTheRoadmapDemoSchedules')}
      </div>
    </>
  )
}
