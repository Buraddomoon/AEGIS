import { number, translate } from './i18n'
import { useQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { api, ApiError, date, Empty, Go, labels, Loading, PageHeading, Panel } from './lib'

const workerStates = () =>
  ({
    recent: [translate('recentHeartbeat'), translate('redisRegisteredARecentHeartbeatOfTheWorker')],
    missing: [translate('heartbeatAbsent'), translate('confirmThatTheWorkerProcessIsActiveAnd')],
    stale: [translate('heartbeatDefeated'), translate('reviewTheWorkerProcessAndItsLocalLogs')],
    invalid: [translate('heartbeatInconclusive'), translate('reviewTheApiAndWorkerClockAndThe')],
    redis_unavailable: [
      translate('redisUnavailable'),
      translate('theApiCouldNotReadTheHeartbeatCheck'),
    ],
  }) as const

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
  worker: { status: keyof ReturnType<typeof workerStates>; age_seconds: number | null }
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
        title: item.deadline_expired
          ? translate('timeLimitForTheQueueExpired')
          : translate('longTermWaitingInLine'),
        fact: translate('registeredWait', seconds(item.wait_seconds)),
        next: translate('checkTheHeartbeatAndWaitForTheWorker'),
      }
    case 'run_heartbeat':
      return {
        title: item.heartbeat_at
          ? translate('executionWithoutRecentUpdate')
          : translate('heartbeatOfMissingExecution'),
        fact: item.heartbeat_at
          ? translate('lastRecorded', date(item.heartbeat_at))
          : translate('inconclusiveProgress'),
        next: translate('openTheExecutionCheckOutTheLastPersistent'),
      }
    case 'cleanup_retained':
      return {
        title: translate('cleaningFailedRetainedReserve'),
        fact: item.ended_at
          ? translate('failureRecordedIn', date(item.ended_at))
          : translate('unconfirmedCleaning'),
        next: item.synthetic
          ? translate('reviewTheImplementationStepsAndConfirmThatThe')
          : translate('requestVerifiedRecoveryFromTheOriginalJobPreserve'),
      }
    case 'run_error':
      return {
        title: labels[item.state] ?? translate('runError'),
        fact: item.ended_at
          ? translate('stateRegisteredAt', date(item.ended_at))
          : translate('timeSNotAvailable'),
        next: translate('reviewTheExecutionTimeLineTheTimeFrame'),
      }
    case 'collection_incomplete': {
      const fact = item.without_source
        ? translate('theScopeOfTheExecutionWasWithoutA')
        : [
            item.complete
              ? translate('collectRegisteredAsComplete')
              : translate('collectRegisteredAsIncomplete'),
            item.alerts_available
              ? translate('alertConsultationAvailable')
              : translate('unconfirmedAlertAvailability'),
            item.telemetry_available
              ? translate('telemetrySourceAvailable')
              : translate('unconfirmedTelemetryAvailability'),
          ].join(' ')
      return {
        title: translate('limitedCollectionAvailability'),
        fact,
        next: item.synthetic
          ? translate('seeTheResultsOfTheSyntheticTestIn')
          : translate('checkOutTheRevisedBindingSourceAvailabilityAnd'),
      }
    }
  }
}

function seconds(value: number | null) {
  return value == null ? translate('unavailable2') : `${number(value)} s`
}

function count(value: Count) {
  return value.truncated ? `${number(value.count)}+` : number(value.count)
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
        title={translate('operationalDiagnostics')}
        description={translate('queueCleaningAndCollectionStatusPleaseReferTo')}
        action={
          <button
            type="button"
            className="button secondary"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            <RefreshCw size={16} /> {translate('updateDiagnosis')}
          </button>
        }
      />
      {query.isLoading && <Loading />}
      {query.isError && (
        <div className="notice danger" role="alert">
          <p>
            {translate('unavailableDiagnosisCheckApiAndReadinessOfPostgresql')}
            {errorId && (
              <>
                <br />
                {translate('requestId')} <code>{errorId}</code>
              </>
            )}
          </p>
        </div>
      )}
      {data && (
        <>
          <Panel title={translate('availabilityAndQueue')} className="operational-panel">
            <div className="operational-summary">
              <div>
                <h3>{translate('workerAndRedis')}</h3>
                <strong role="status">{workerStates()[data.worker.status][0]}</strong>
                <p>{workerStates()[data.worker.status][1]}</p>
                <p>
                  {translate('age')} {seconds(data.worker.age_seconds)} {translate('threshold')}{' '}
                  {data.limits.worker_stale_seconds} {translate('s')}
                </p>
              </div>
              <div>
                <h3>{translate('rowPostgresql')}</h3>
                <strong>
                  {count(data.queue)} {translate('inLine')}
                </strong>
                <p>
                  {translate('largestRecordedWait')} {seconds(data.queue.oldest_seconds)}
                </p>
                {data.queue.depth_warning && (
                  <p className="operational-warning">
                    {translate('linePressureThreshold')} {data.limits.queue_depth_warning}{' '}
                    {translate('jobsHitFollowQueueEvolutionAndWorkerAvailability')}
                  </p>
                )}
                <p>
                  {translate('standbyAlertFrom')} {data.limits.queue_age_seconds}{' '}
                  {translate('sOrAfterTheDeadlineOfTheJob')}
                </p>
              </div>
            </div>
          </Panel>
          <Panel
            title={translate('actionableProblems')}
            subtitle={translate(
              'heartbeatOfTheExecutionConsideredOldFromS',
              data.limits.run_stale_seconds,
            )}
            className="operational-panel"
          >
            <dl className="operational-counts">
              <div>
                <dt>{translate('executionsWithoutRecentHeartbeat')}</dt>
                <dd>{count(data.stale_runs)}</dd>
              </div>
              <div>
                <dt>{translate('reservesWithheldDueToCleaningFailure')}</dt>
                <dd>{count(data.cleanup)}</dd>
              </div>
              <div>
                <dt>
                  {translate('errorExecutionsOn')} {data.limits.history_hours} {translate('h')}
                </dt>
                <dd>{count(data.recent_errors)}</dd>
              </div>
              <div>
                <dt>
                  {translate('collectionsWithLimitedAvailabilityIn')} {data.limits.history_hours}{' '}
                  {translate('h')}
                </dt>
                <dd>{count(data.recent_collections)}</dd>
              </div>
            </dl>
            {data.findings.length === 0 ? (
              <Empty title={translate('noProblemsPerExecutionInTheSample')}>
                {translate('seeAvailabilityAboveNoLimitedCollectionRecordsAvailability')}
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
                        {item.synthetic ? translate('syntheticDemo') : translate('realEnvironment')}{' '}
                        · {labels[item.state] ?? item.state}
                      </p>
                      <p>{detail.fact}</p>
                      {item.code === 'collection_incomplete' && (
                        <>
                          <p>
                            {translate('test')} <code>{item.execution_id}</code> ·{' '}
                            {date(item.recorded_at)}
                          </p>
                          <p>
                            {translate('window')}{' '}
                            {item.window_satisfied == null
                              ? translate('noRecord')
                              : item.window_satisfied
                                ? translate('reached')
                                : translate('notReached')}
                            {' · '}
                            {translate('approvedWait')} {seconds(item.wait_seconds)}
                            {' · '}
                            {translate('recordedDuration')} {seconds(item.elapsed_seconds)}
                            {' · '}
                            {translate('attempts')}{' '}
                            {item.attempts ?? translate('unavailablePlural')}
                          </p>
                        </>
                      )}
                      {item.deadline_at && (
                        <p>
                          {translate('deadlineForImplementation')} {date(item.deadline_at)}
                        </p>
                      )}
                      <p>{detail.next}</p>
                      <p>
                        {translate('laboratory')} <code>{item.lab_id}</code>
                      </p>
                      <Go to={`executions/${item.run_id}`}>
                        {translate('viewExecution')} <code>{item.run_id}</code>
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
                {translate('until')} {data.limits.detail_limit}{' '}
                {translate('categoryDetailsOpenExecutionsToConsultOtherRecords')}
              </p>
            )}
            <p>
              {translate('observationOn')} {date(data.observed_at)} {translate('requestId2')}{' '}
              <code>{data.request_id}</code>
            </p>
          </Panel>
        </>
      )}
    </>
  )
}
