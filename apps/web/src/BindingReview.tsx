import { translate } from './i18n'
import type { Lab } from './types'
import { date, Failure, Loading, Modal, useData } from './lib'

export interface BindingReviewState {
  format: 'aegis-linux-binding-review/1'
  laboratory_id: string
  environment_version: number
  reviewed_at: string
  status: 'blocked' | 'persisted_prerequisites_satisfied'
  blockers: string[]
  nonterminal_runs: number
  nonterminal_tests: number
  dispatches_examined: number
  dispatch_history_complete: boolean
  unconfirmed_cleanup_count: number
  unconfirmed_execution_ids: string[]
  unconfirmed_sample_truncated: boolean
  runner_contacted: false
  journal_verified: false
  activation_permitted: false
  normal_operation_permitted: false
}

const reasons: Record<string, string> = {
  get not_linux() {
    return translate('thisLabIsnTLinux')
  },
  get laboratory_authorized() {
    return translate('repealTheAuthorizationBeforeReviewingTheBond')
  },
  get laboratory_reserved() {
    return translate('thereIsAnActiveReservePreserveTheOriginal')
  },
  get nonterminal_runs() {
    return translate('thereAreRequestsOrExecutionsThatHaveNot')
  },
  get nonterminal_tests() {
    return translate('thereArePendingTestsIncludingChildrenOfFinished')
  },
  get dispatch_history_limit() {
    return translate('historyExceedsRevisionLimitQueryIsIncomplete')
  },
  get unconfirmed_cleanup() {
    return translate('thereAreDyspatchesWithoutFullCleanupConfirmationFrom')
  },
}

function matches(state: BindingReviewState, lab: Lab): boolean {
  return (
    state.format === 'aegis-linux-binding-review/1' &&
    state.laboratory_id === lab.id &&
    state.environment_version === lab.environment_version &&
    typeof state.reviewed_at === 'string' &&
    Number.isFinite(Date.parse(state.reviewed_at)) &&
    Array.isArray(state.blockers) &&
    state.blockers.every((item) => typeof item === 'string') &&
    Array.isArray(state.unconfirmed_execution_ids) &&
    state.unconfirmed_execution_ids.length <= 25 &&
    state.unconfirmed_execution_ids.every((item) => typeof item === 'string') &&
    [
      state.nonterminal_runs,
      state.nonterminal_tests,
      state.dispatches_examined,
      state.unconfirmed_cleanup_count,
    ].every((count) => Number.isSafeInteger(count) && count >= 0) &&
    state.dispatches_examined <= 1000 &&
    typeof state.dispatch_history_complete === 'boolean' &&
    typeof state.unconfirmed_sample_truncated === 'boolean' &&
    state.runner_contacted === false &&
    state.journal_verified === false &&
    state.activation_permitted === false &&
    state.normal_operation_permitted === false &&
    (state.status === 'blocked'
      ? state.blockers.length > 0
      : state.status === 'persisted_prerequisites_satisfied' &&
        state.blockers.length === 0 &&
        state.dispatch_history_complete &&
        state.nonterminal_runs === 0 &&
        state.nonterminal_tests === 0 &&
        state.unconfirmed_cleanup_count === 0 &&
        state.unconfirmed_execution_ids.length === 0 &&
        !state.unconfirmed_sample_truncated)
  )
}

export function BindingReview({ lab, onClose }: { lab: Lab; onClose: () => void }) {
  const data = useData<BindingReviewState>(`/labs/${lab.id}/binding-review`)
  const state = data.data
  return (
    <Modal title={translate('bindingTrendsLinux')} onClose={onClose}>
      <p>
        {translate('revisionOfTheHistoryOf')} {lab.name}
        {translate('theRunnerAndSiemAreNotConsulted')}
      </p>
      <button className="button" disabled={data.isFetching} onClick={() => void data.refetch()}>
        {translate('updateRevision')}
      </button>
      {data.isFetching ? (
        <Loading />
      ) : data.error ? (
        <Failure error={data.error} />
      ) : state && !matches(state, lab) ? (
        <Failure
          error={
            new Error(
              'Revisão incompatível com o laboratório ou versão do ambiente. Atualize os dados.',
            )
          }
        />
      ) : state ? (
        <>
          <div className={`notice${state.status === 'blocked' ? ' warning' : ''}`} role="status">
            {state.status === 'blocked'
              ? translate('revisionOfTheBlockedBond')
              : translate('prerequisitesContinuedActivationContinuesWithoutAuthorization')}
          </div>
          <dl>
            <dt>{translate('environmentVersionQuery')}</dt>
            <dd>
              v{state.environment_version} · {date(state.reviewed_at)}
            </dd>
            <dt>{translate('requestsOrPendingExecutionsPendingTests')}</dt>
            <dd>
              {state.nonterminal_runs} / {state.nonterminal_tests}
            </dd>
            <dt>{translate('dispatchesExaminedUnconfirmedCleanupAmongTheExamined')}</dt>
            <dd>
              {state.dispatches_examined} / {state.unconfirmed_cleanup_count}
            </dd>
            <dt>{translate('historyOfDispatches')}</dt>
            <dd>
              {state.dispatch_history_complete
                ? translate('completeInThisQuery')
                : translate('incompleteNoReleaseAllowed')}
            </dd>
          </dl>
          {state.blockers.length > 0 && (
            <ul>
              {state.blockers.map((reason) => (
                <li key={reason}>{reasons[reason] ?? translate('unknownBlocker')}</li>
              ))}
            </ul>
          )}
          {state.unconfirmed_execution_ids.length > 0 && (
            <details>
              <summary>{translate('testIdentifiersWithoutCleanupConfirmed')}</summary>
              <ul className="mono">
                {state.unconfirmed_execution_ids.map((id) => (
                  <li key={id}>{id}</li>
                ))}
              </ul>
              {state.unconfirmed_sample_truncated && (
                <p>{translate('sampleLimitedToTestsThereAreOtherTo')}</p>
              )}
            </details>
          )}
          <p>
            {translate('cancelPendingRequestsOn')}{' '}
            <a className="text-link" href="#executions">
              {translate('executions')}
            </a>
            {translate('cleanupRequiresConfirmationOfTheOriginalJobPreserve')}
          </p>
        </>
      ) : null}
    </Modal>
  )
}
