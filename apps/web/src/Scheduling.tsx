import { countMessage, translate } from './i18n'
import { useState } from 'react'
import { CalendarClock, Pause, Plus, ShieldCheck, XCircle } from 'lucide-react'
import { ScheduledReports } from './ScheduledReports'
import {
  api,
  Badge,
  date,
  Empty,
  Failure,
  Go,
  Loading,
  Modal,
  navigate,
  PageHeading,
  Panel,
  Submit,
  useAction,
  useData,
} from './lib'
import type {
  Campaign,
  Lab,
  Page,
  Schedule,
  ScheduleDetail,
  ScheduleOccurrence,
  User,
} from './types'

export function Scheduling({ user, id }: { user: User; id?: string }) {
  const [creating, setCreating] = useState(false),
    [offset, setOffset] = useState(0)
  const list = useData<Page<Schedule>>(`/schedules?limit=25&offset=${offset}`, 3000)
  const campaigns = useData<Page<Campaign>>('/campaigns?limit=1000')
  return (
    <>
      <PageHeading
        eyebrow={translate('controlAuthorization')}
        title={translate('schedules')}
        description={translate('recurringCampaignsWithExplicitPermissionAndPersistentLimits')}
        action={
          user.role !== 'viewer' && (
            <button className="button primary" onClick={() => setCreating(true)}>
              <Plus size={17} /> {translate('newSchedule')}
            </button>
          )
        }
      />
      <div className="notice">
        <CalendarClock size={19} /> {translate('demoUsesSyntheticDataLinuxOperatesAReal')}
      </div>
      <Panel
        title={translate('implementationPlans')}
        subtitle={translate('creationDoesNotAuthorizeExecutionOnlyAdministratorsCan')}
      >
        {list.isLoading ? (
          <Loading />
        ) : list.error ? (
          <Failure error={list.error} />
        ) : list.data?.items.length ? (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{translate('campaign')}</th>
                    <th>{translate('status')}</th>
                    <th>{translate('nextTime')}</th>
                    <th>{translate('consumption')}</th>
                    <th>{translate('cadence')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {list.data.items.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <strong>
                          {campaigns.data?.items.find((c) => c.id === s.campaign_id)?.name ??
                            s.campaign_id.slice(0, 8)}
                        </strong>
                        <small>
                          {s.id.slice(0, 8)} ·{' '}
                          {s.scope.mode === 'demo' && s.scope.synthetic === true
                            ? translate('syntheticDemo2')
                            : s.scope.mode === 'linux' && s.scope.synthetic === false
                              ? 'Linux · real'
                              : translate('unknownOrigin')}
                        </small>
                      </td>
                      <td>
                        <Badge value={s.state} />
                      </td>
                      <td>{s.state === 'ACTIVE' ? date(s.next_due_at) : '—'}</td>
                      <td>
                        {s.occurrences_count} / {s.max_occurrences} {translate('schedules2')}
                      </td>
                      <td>
                        {s.interval_seconds} {translate('s')}
                      </td>
                      <td>
                        <Go to={`schedules/${s.id}`}>{translate('details')}</Go>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pagination">
              <button
                className="button"
                disabled={!offset}
                onClick={() => setOffset(Math.max(0, offset - 25))}
              >
                {translate('previous')}
              </button>
              <span>
                {offset + 1}–{Math.min(offset + 25, list.data.total)} {translate('of')}{' '}
                {list.data.total}
              </span>
              <button
                className="button"
                disabled={offset + 25 >= list.data.total}
                onClick={() => setOffset(offset + 25)}
              >
                {translate('next')}
              </button>
            </div>
          </>
        ) : (
          <Empty title={translate('noScheduleCreated')}>
            {translate('createACampaignAndSetThePeriodCadence')}
          </Empty>
        )}
      </Panel>
      {id && <ScheduleView key={id} id={id} user={user} />}
      {creating && <ScheduleForm onClose={() => setCreating(false)} />}
    </>
  )
}

function localTime(value: Date) {
  return new Date(value.getTime() - value.getTimezoneOffset() * 60000).toISOString().slice(0, 19)
}

export function ScheduleForm({ onClose }: { onClose: () => void }) {
  const campaigns = useData<Page<Campaign>>('/campaigns?limit=1000'),
    labs = useData<Page<Lab>>('/labs?limit=1000'),
    { busy, run } = useAction()
  const [campaign, setCampaign] = useState(''),
    [interval, setInterval] = useState(3600),
    [limit, setLimit] = useState(5),
    [duration, setDuration] = useState(60),
    [start, setStart] = useState(() => localTime(new Date(Date.now() + 120000))),
    [end, setEnd] = useState(() => localTime(new Date(Date.now() + 86400000))),
    [error, setError] = useState(''),
    [confirmedReal, setConfirmedReal] = useState(false)
  const selected = campaigns.data?.items.find((item) => item.id === campaign)
  const selectedLab = labs.data?.items.find((item) => item.id === selected?.laboratory_id)
  const real = selectedLab?.kind === 'linux'
  const supported = ['demo', 'linux'].includes(selectedLab?.kind ?? '')
  return (
    <Modal title={translate('newSchedule')} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!supported || (real && !confirmedReal)) {
            setError(translate('confirmLabModeAndActualIntentBeforeProposing'))
            return
          }
          if (
            interval < duration ||
            new Date(end) <= new Date(start) ||
            new Date(start).getTime() <= Date.now()
          ) {
            setError(translate('checkTheFuturePeriodAndUseIntervalGreater'))
            return
          }
          setError('')
          void run(async () => {
            const created = await api<Schedule>('/schedules', {
              method: 'POST',
              body: JSON.stringify({
                campaign_id: campaign,
                interval_seconds: interval,
                max_occurrences: limit,
                max_duration_seconds: duration,
                starts_at: new Date(start).toISOString(),
                ends_at: new Date(end).toISOString(),
                ...(real ? { confirm_real_execution: confirmedReal } : {}),
              }),
            })
            onClose()
            navigate(`schedules/${created.id}`)
          }, translate('planCreatedExpectsExplicitApprovalFromAnAdministrator'))
        }}
      >
        {campaigns.error && <Failure error={campaigns.error} />}
        {labs.error && <Failure error={labs.error} />}
        <label>
          {translate('campaign')}
          <select
            required
            value={campaign}
            onChange={(e) => {
              setCampaign(e.target.value)
              setConfirmedReal(false)
            }}
          >
            <option value="">{translate('selectTheCampaign')}</option>
            {campaigns.data?.items.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ·{' '}
                {labs.data?.items.find((l) => l.id === c.laboratory_id)?.kind === 'linux'
                  ? translate('realLinux')
                  : labs.data?.items.find((l) => l.id === c.laboratory_id)?.kind === 'demo'
                    ? 'Demo'
                    : translate('unavailableMode')}
              </option>
            ))}
          </select>
        </label>
        {real && (
          <>
            <p className="notice">{translate('realLinuxOnlyTheOriginalBenignMarkerOne')}</p>
            <label className="checkbox-label">
              <input
                type="checkbox"
                required
                checked={confirmedReal}
                onChange={(e) => setConfirmedReal(e.target.checked)}
              />{' '}
              {translate('iMProposingActualExecutionsDelimitedInThis')}
            </label>
          </>
        )}
        <div className="form-grid">
          <label>
            {translate('startLocalTime')}
            <input
              required
              type="datetime-local"
              step="1"
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </label>
          <label>
            {translate('endOfAuthorisationLocalTime')}
            <input
              required
              type="datetime-local"
              step="1"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
        </div>
        <div className="form-grid">
          <label>
            {translate('intervalInSeconds')}
            <input
              required
              type="number"
              min="60"
              max="2592000"
              value={interval}
              onChange={(e) => setInterval(Number(e.target.value))}
            />
          </label>
          <label>
            {translate('maximumTimes')}
            <input
              required
              type="number"
              min="1"
              max="100"
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
            />
          </label>
        </div>
        <label>
          {translate('maximumDurationPerExecutionSeconds')}
          <input
            required
            type="number"
            min="10"
            max="300"
            value={duration}
            onChange={(e) => setDuration(Number(e.target.value))}
          />
        </label>
        <p className="muted-text">{translate('startInUpToDaysEndInUp')}</p>
        {error && (
          <div className="notice danger" role="alert">
            {error}
          </div>
        )}
        <div className="form-actions">
          <button type="button" className="button" onClick={onClose}>
            {translate('cancel')}
          </button>
          <Submit busy={busy} disabled={!supported || (real && !confirmedReal)}>
            {translate('createPlan')}
          </Submit>
        </div>
      </form>
    </Modal>
  )
}

function ScheduleView({ id, user }: { id: string; user: User }) {
  const data = useData<ScheduleDetail>(`/schedules/${id}`, 3000),
    [offset, setOffset] = useState(0)
  const history = useData<Page<ScheduleOccurrence>>(
    `/schedules/${id}/occurrences?limit=25&offset=${offset}`,
    3000,
  )
  const [intent, setIntent] = useState<'approve' | 'pause' | 'revoke' | null>(null),
    [confirmed, setConfirmed] = useState(false),
    { busy, run } = useAction()
  if (data.isLoading) return <Loading />
  if (data.error) return <Failure error={data.error} />
  if (!data.data) return null
  const s = data.data,
    real = s.scope.mode === 'linux' && s.scope.synthetic === false,
    canApprove =
      ['PENDING_APPROVAL', 'PAUSED'].includes(s.state) &&
      user.role === 'administrator' &&
      (!real || s.created_by !== user.id)
  if (
    s.id !== id ||
    s.synthetic !== s.scope.synthetic ||
    !['demo', 'linux'].includes(s.scope.mode) ||
    s.scope.synthetic !== (s.scope.mode === 'demo')
  )
    return <Failure error={new Error('Modo ou plano recebido não corresponde ao agendamento.')} />
  return (
    <>
      <Panel
        title={translate('plan', s.id.slice(0, 8))}
        subtitle={translate('aChangeRequiresANewPlan')}
      >
        <div className="schedule-detail">
          <div className="toolbar">
            <Badge value={s.state} />
            <span className="subtle-tag">
              {real ? translate('linuxReal') : translate('synthetic')}
            </span>
          </div>
          <div className="schedule-facts">
            <p>
              <small>{translate('periodApproved')}</small>
              {date(s.starts_at)} → {date(s.ends_at)}
            </p>
            <p>
              <small>{translate('cadenceMaximumDuration')}</small>
              {s.interval_seconds} {translate('s2')} {s.max_duration_seconds} {translate('s')}
            </p>
            <p>
              <small>{translate('budgetConsumed')}</small>
              {s.occurrences_count} {translate('of')} {s.max_occurrences} {translate('schedules2')}
            </p>
            <p>
              <small>{translate('environment2')}</small>
              {real ? translate('realLinux') : 'Demo'} {translate('version')}{' '}
              {s.scope.environment_version}
            </p>
            <p>
              <small>{translate('maximumCompetition')}</small>
              {translate('oneExecutionPerLaboratoryFailedCleanupKeepsThe')}
            </p>
          </div>
          <p>{s.scope.test_definitions.map((t) => `${t.name} (v${t.version})`).join(' · ')}</p>
          {real && (
            <p className="notice">
              {translate('active2')} {s.scope.asset_id}
              {translate('preflightUsersAndTrustAreRevalidatedInEach')}
            </p>
          )}
          {real && s.created_by === user.id && (
            <p>{translate('reviewRequiresAnotherActiveAdministrator')}</p>
          )}
          <p className="muted-text">
            {translate('ruleVersionsInSnapshot')} {Object.keys(s.scope.rule_versions).length}
            {translate('registerSigmaDoesNotMeanImplantationInSiem')}
          </p>
          <details>
            <summary>{translate('hashAndAuthorisedPlan')}</summary>
            <pre>
              {JSON.stringify({ plan_hash: s.plan_hash, ...s.plan, scope: s.scope }, null, 2)}
            </pre>
          </details>
          {s.reason && (
            <div className={`notice ${s.state === 'INVALIDATED' ? 'danger' : ''}`}>{s.reason}</div>
          )}
          <div className="toolbar">
            {canApprove && (
              <button
                className="button primary"
                onClick={() => {
                  setConfirmed(false)
                  setIntent('approve')
                }}
              >
                <ShieldCheck size={16} /> {translate('reviewRecurrentAuthorisation')}
              </button>
            )}
            {user.role !== 'viewer' && ['ACTIVE', 'PENDING_APPROVAL'].includes(s.state) && (
              <button className="button" onClick={() => setIntent('pause')}>
                <Pause size={16} /> {translate('pausePlan')}
              </button>
            )}
            {user.role === 'administrator' && s.state !== 'REVOKED' && (
              <button className="button danger" onClick={() => setIntent('revoke')}>
                <XCircle size={16} /> {translate('repealAuthorization')}
              </button>
            )}
          </div>
          {s.authorizations.length > 0 && (
            <details>
              <summary>
                {translate('historyOfAuthorisations')}
                {s.authorizations.length})
              </summary>
              {s.authorizations.map((g) => (
                <p key={g.id}>
                  <code>{g.id}</code> · {date(g.created_at)} ·{' '}
                  {g.revoked_at
                    ? translate('repealedIn', date(g.revoked_at))
                    : translate('validityUpTo', date(g.expires_at))}
                </p>
              ))}
            </details>
          )}
        </div>
      </Panel>
      <Panel
        title={translate('timeHistory')}
        subtitle={translate('eachOccurrencePreservesTheAuthorizationOfOriginDescartes')}
      >
        {history.isLoading ? (
          <Loading />
        ) : history.error ? (
          <Failure error={history.error} />
        ) : history.data?.items.length ? (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{translate('scheduledTime')}</th>
                    <th>{translate('shootingResult')}</th>
                    <th>{translate('reason')}</th>
                    <th>{translate('execution')}</th>
                  </tr>
                </thead>
                <tbody>
                  {history.data.items.map((o) => (
                    <tr key={o.id}>
                      <td>{date(o.scheduled_for)}</td>
                      <td>
                        <Badge value={o.status === 'QUEUED' ? 'DISPATCHED' : o.status} />
                      </td>
                      <td>
                        {o.reason}
                        <small>
                          {translate('authorisation')} {o.authorization_id.slice(0, 8)}
                        </small>
                      </td>
                      <td>
                        {o.run_id ? (
                          <Go to={`executions/${o.run_id}`}>{translate('viewExecution')}</Go>
                        ) : (
                          translate('notExecuted')
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pagination">
              <button
                className="button"
                disabled={!offset}
                onClick={() => setOffset(Math.max(0, offset - 25))}
              >
                {translate('previous')}
              </button>
              <span>{countMessage('occurrences', history.data.total)}</span>
              <button
                className="button"
                disabled={offset + 25 >= history.data.total}
                onClick={() => setOffset(offset + 25)}
              >
                {translate('next')}
              </button>
            </div>
          </>
        ) : (
          <Empty title={translate('noHoursProcessed')}>
            {translate('theWorkerOnlyFiresActivePlansInsideThe')}
          </Empty>
        )}
      </Panel>
      <ScheduledReports key={id} scheduleId={id} synthetic={s.synthetic} />
      {intent && (
        <Modal
          title={
            intent === 'approve'
              ? translate('authorizeRecurringExecutions')
              : intent === 'pause'
                ? translate('pauseSchedule')
                : translate('repealSchedule')
          }
          onClose={() => setIntent(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void run(
                async () => {
                  await api(`/schedules/${id}/${intent}`, {
                    method: 'POST',
                    body: JSON.stringify(
                      intent === 'approve'
                        ? {
                            confirm_plan_hash: s.plan_hash,
                            confirm_automatic_execution: true,
                            ...(real ? { confirm_real_execution: true } : {}),
                          }
                        : { confirm: true },
                    ),
                  })
                  setIntent(null)
                },
                intent === 'approve'
                  ? translate('authorizationRegisteredWorkerCanStartAutomaticallyWithinLimits')
                  : translate('activeExecutionsWillObserveCancellationAndCleanup'),
              )
            }}
          >
            {intent === 'approve' ? (
              <>
                <p>
                  {real
                    ? translate('authorizeTheAutomaticOnsetOfRealEffectsOf')
                    : translate('autostartTheDemoSimulationsWithoutFurtherConfirmationsPer')}
                </p>
                <ul>
                  <li>
                    {translate('cadence2')} {s.interval_seconds} {translate('seconds')}
                  </li>
                  <li>
                    {translate('theyReStillLeft')} {s.max_occurrences - s.occurrences_count}{' '}
                    {translate('schedulesIncludingDiscards')}
                  </li>
                  <li>
                    {translate('maximumDuration')} {s.max_duration_seconds}{' '}
                    {translate('secondsPerExecutionLimitedByTheEndOf')}
                  </li>
                  <li>
                    {translate('window2')} {date(s.starts_at)} {translate('until2')}{' '}
                    {date(s.ends_at)}.
                  </li>
                  <li>{translate('pauseRequiresNewApprovalToResumeAndPreserve')}</li>
                </ul>
                <code className="schedule-hash">{s.plan_hash}</code>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    required
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />{' '}
                  {real
                    ? translate('iReviewedActiveTestVersionsTrustIsolationAnd')
                    : translate('iVeReviewedTheScopeAndAuthorizedThe')}
                </label>
              </>
            ) : (
              <p>
                {translate('queueExecutionsWillBeCancelledAStepThat')}{' '}
                {intent === 'pause'
                  ? translate('resumingRequiresNewAdministrativeApproval')
                  : translate('thisRevocationIsFinalCreateAnotherPlanIf')}
              </p>
            )}
            <div className="form-actions">
              <button type="button" className="button" onClick={() => setIntent(null)}>
                {translate('back')}
              </button>
              <Submit busy={busy} disabled={intent === 'approve' && !confirmed}>
                {intent === 'approve'
                  ? real
                    ? translate('authorizeRealPlan')
                    : translate('authorizeDemoPlan')
                  : intent === 'pause'
                    ? translate('confirmPause')
                    : translate('confirmRevocation')}
              </Submit>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
