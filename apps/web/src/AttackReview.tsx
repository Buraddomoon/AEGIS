import { countMessage, number, translate } from './i18n'
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, Empty, Failure, Loading, Modal, Panel } from './lib'
import type { Page } from './types'

interface ReviewItem {
  plan_sha256: string
  candidate_id: string
  candidate_version: string
}
interface Change {
  id: string
  name: string
  kind: 'added' | 'changed' | 'absent'
  fields: string[]
  before: Record<string, unknown>
  after: Record<string, unknown>
}
interface Review extends ReviewItem {
  source_commit: string
  source_sha256: string
  license_sha256: string
  source_url: string
  provenance: string
  base_release_id: string
  database_scope: { host: string; port: number; database: string; schema: string }
  publication_status: 'not_applied' | 'already_applied'
  blockers: string[]
  counts: Record<string, number>
  reference_context?: {
    previous_format: string
    candidate_format: string
    objects: number
    relationships: number
  }
  changes: Page<Change>
  tests_requiring_review: Page<{
    id: string
    version: number
    technique_id: string
    approved: boolean
  }>
  test_reference_count: number
  authorization_policy: string
}
interface Instruction {
  plan_sha256: string
  candidate_id: string
  status: string
  command: string
  limitation: string
}
const base = '/catalog/attack/reviews'
const countLabels: Record<string, string> = {
  get active() {
    return translate('activeTechniquesAfterPublication')
  },
  get added() {
    return translate('additions')
  },
  get changed() {
    return translate('amendments')
  },
  get absent() {
    return translate('outOfTheCandidateVersion')
  },
  get pending_runs() {
    return translate('pendingExecutions')
  },
  get reservations() {
    return translate('laboratoryReserves')
  },
  get resumable_schedules() {
    return translate('resumableSchedules')
  },
}
const blockerLabels: Record<string, string> = {
  get projection_or_state_drift() {
    return translate('projectionOrStateDiffersFromHistory')
  },
  get license_review_required() {
    return translate('licenseRequiresRevisionInTheRepository')
  },
  get catalog_downgrade() {
    return translate('downgradeRefused')
  },
  get same_version_source_changed() {
    return translate('sourceOfTheSameVersionWasChanged')
  },
  get immutable_version_conflict() {
    return translate('conflictWithUnchangeableVersion')
  },
  get technique_identity_conflict() {
    return translate('conflictOfIdentityAttCkStix')
  },
  get execution_or_schedule_in_scope() {
    return translate('thereAreExecutionsReservationsOrPendingAppointments')
  },
}

export function AttackReview() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="button" onClick={() => setOpen(true)}>
        {translate('reviewUpdateAttCk')}
      </button>
      {open && <ReviewBrowser onClose={() => setOpen(false)} />}
    </>
  )
}

function ReviewBrowser({ onClose }: { onClose: () => void }) {
  const [selected, setSelected] = useState<string | null>(null),
    [page, setPage] = useState(0),
    [changePage, setChangePage] = useState(0),
    [testPage, setTestPage] = useState(0),
    [revision, setRevision] = useState(0)
  const listing = useQuery({
    queryKey: [base, page, revision],
    queryFn: () =>
      api<Page<ReviewItem> & { status: string }>(`${base}?offset=${page * 20}&limit=20`),
    retry: false,
    gcTime: 0,
  })
  return (
    <Modal title={translate('administrativeRevisionAttCk')} onClose={onClose}>
      <p>{translate('plansPreparedInTheHostPublicationRequiresExact')}</p>
      <button
        className="button"
        onClick={() => {
          setSelected(null)
          setChangePage(0)
          setTestPage(0)
          setRevision((value) => value + 1)
        }}
      >
        {translate('reloadPlans')}
      </button>
      {selected ? (
        <>
          <button className="button" onClick={() => setSelected(null)}>
            {translate('backToPlan')}
          </button>
          <ReviewDetail
            key={`${selected}:${changePage}:${testPage}:${revision}`}
            identity={selected}
            changePage={changePage}
            testPage={testPage}
            onChangePage={setChangePage}
            onTestPage={setTestPage}
          />
        </>
      ) : listing.isFetching ? (
        <Loading />
      ) : listing.error ? (
        <Failure error={listing.error} />
      ) : listing.data?.status === 'disabled' ? (
        <Empty title={translate('webReviewDisabledInThisDeployment')}>
          {translate('preparationAndPlanningRemainAvailableAtTheHost')}
        </Empty>
      ) : (
        <>
          {listing.data?.items.map((item) => (
            <Panel key={item.plan_sha256}>
              <h3>
                {translate('enterpriseV')}
                {item.candidate_version}
              </h3>
              <p>{translate('planSavedSituationWillBeRevalidatedWhenOpening')}</p>
              <code className="review-hash">{item.plan_sha256}</code>
              <button
                className="button"
                onClick={() => {
                  setChangePage(0)
                  setTestPage(0)
                  setSelected(item.plan_sha256)
                }}
              >
                {translate('inspectPlan')}
              </button>
            </Panel>
          ))}
          {!listing.data?.items.length && (
            <Empty title={translate('noPlanPrepared')}>
              {translate('prepareAndPlanAnOfficialCandidateAtThe')}
            </Empty>
          )}
          <Pagination
            label={translate('plan2')}
            page={page}
            total={listing.data?.total ?? 0}
            onPage={setPage}
          />
        </>
      )}
    </Modal>
  )
}

function Pagination({
  label,
  page,
  total,
  onPage,
}: {
  label: string
  page: number
  total: number
  onPage: (page: number) => void
}) {
  return (
    <div className="pagination attack-review-pagination" aria-label={translate('page', label)}>
      <button className="button" disabled={!page} onClick={() => onPage(page - 1)}>
        {translate('prev')} {label}
      </button>
      <span>
        {translate('page2')} {number(page + 1)} · {countMessage('records', total)}
      </span>
      <button
        className="button"
        disabled={(page + 1) * 20 >= total}
        onClick={() => onPage(page + 1)}
      >
        {translate('next2')} {label}
      </button>
    </div>
  )
}

function ReviewDetail({
  identity,
  changePage,
  testPage,
  onChangePage,
  onTestPage,
}: {
  identity: string
  changePage: number
  testPage: number
  onChangePage: (page: number) => void
  onTestPage: (page: number) => void
}) {
  const data = useQuery({
    queryKey: [base, identity, changePage, testPage],
    queryFn: () =>
      api<Review>(
        `${base}/${identity}?offset=${changePage * 20}&test_offset=${testPage * 20}&limit=20`,
      ),
    retry: false,
    gcTime: 0,
  })
  const [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [instruction, setInstruction] = useState<Instruction | null>(null),
    [error, setError] = useState<Error | null>(null),
    request = useRef(0)
  useEffect(() => {
    setConfirmed(false)
    setInstruction(null)
    setError(null)
    setBusy(false)
    return () => {
      request.current += 1
    }
  }, [data.dataUpdatedAt, data.isFetching])
  if (data.isFetching) return <Loading />
  if (data.error) return <Failure error={data.error} />
  const plan = data.data
  if (!plan || plan.plan_sha256 !== identity)
    return <Empty title={translate('identityOfTheDivergentPlanReload')} />
  const blocked = plan.blockers.length > 0 || plan.publication_status !== 'not_applied'
  async function validate() {
    const token = ++request.current
    setBusy(true)
    setInstruction(null)
    setError(null)
    try {
      const result = await api<Instruction>(`${base}/${identity}/instruction`, {
        cache: 'no-store',
      })
      if (token !== request.current) return
      if (
        result.plan_sha256 !== identity ||
        result.candidate_id !== plan!.candidate_id ||
        result.status !== 'host_only_not_applied'
      )
        throw new Error(translate('confirmationDiffersFromTheRevisedArtifact'))
      setInstruction(result)
    } catch (reason) {
      if (token === request.current) {
        setError(reason as Error)
        setConfirmed(false)
      }
    } finally {
      if (token === request.current) setBusy(false)
    }
  }
  return (
    <section className="attack-review" aria-label={translate('planAttCkRevalidated')}>
      <h3>
        {translate('enterpriseV')}
        {plan.candidate_version} ·{' '}
        {plan.publication_status === 'already_applied'
          ? translate('alreadyApplied')
          : translate('notYetApplied')}
      </h3>
      <dl className="review-identifiers">
        {Object.entries({
          [translate('planSha256')]: plan.plan_sha256,
          [translate('exactCandidate')]: plan.candidate_id,
          [translate('previousRelease')]: plan.base_release_id,
          [translate('provenance')]: plan.provenance,
          [translate('officialCommitDisplay')]: plan.source_commit,
          [translate('bundleSha256')]: plan.source_sha256,
          [translate('licenceSha256')]: plan.license_sha256,
          [translate('source')]: plan.source_url,
          [translate('reviewedDestination')]: translate(
            'schema',
            plan.database_scope.host,
            String(plan.database_scope.port),
            plan.database_scope.database,
            plan.database_scope.schema,
          ),
        }).map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <code>{value}</code>
            </dd>
          </div>
        ))}
      </dl>
      <h4>{translate('impactAndBlockers')}</h4>
      {plan.reference_context && (
        <p>
          {translate('catalogueProfile')} {plan.reference_context.previous_format} →{' '}
          {plan.reference_context.candidate_format} · {plan.reference_context.objects}{' '}
          {translate('contextReferences')} {plan.reference_context.relationships}{' '}
          {translate('publishingANewReleaseSeparatesTheCurrentCoverage')}
        </p>
      )}
      <dl>
        {Object.entries(plan.counts).map(([key, value]) => (
          <div key={key}>
            <dt>{countLabels[key] ?? key}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p>{plan.authorization_policy}</p>
      <p>{translate('absenceMeansOutsideTheCandidateVersionItDoes')}</p>
      {plan.blockers.map((blocker) => (
        <p className="notice warning" key={blocker}>
          {blockerLabels[blocker] ?? blocker}
        </p>
      ))}
      <h4>{translate('technicalDiff')}</h4>
      {plan.changes.items.map((change) => (
        <details key={change.id}>
          <summary>
            {change.id} · {change.name} ·{' '}
            {change.kind === 'absent'
              ? translate('outOfTheCandidateVersion')
              : change.kind === 'added'
                ? translate('addition')
                : translate('amendment')}
          </summary>
          {change.fields.map((field) => (
            <div key={field}>
              <h5>{field}</h5>
              <p>{translate('before')}</p>
              <pre>{JSON.stringify(change.before[field], null, 2)}</pre>
              <p>{translate('later')}</p>
              <pre>{JSON.stringify(change.after[field], null, 2)}</pre>
            </div>
          ))}
        </details>
      ))}
      {!plan.changes.total && <p>{translate('noChangeInTheProjectionOfTechniques')}</p>}
      <Pagination
        label={translate('changes')}
        page={changePage}
        total={plan.changes.total}
        onPage={onChangePage}
      />
      <h4>{translate('testsAffectedByWithdrawalOrAbsence')}</h4>
      <p>
        {plan.test_reference_count} {translate('testReferencesIncludedInThePlanHash')}
      </p>
      {plan.tests_requiring_review.items.map((test) => (
        <p key={test.id}>
          {test.id} v{test.version} · {test.technique_id} ·{' '}
          {test.approved
            ? translate('approvedOnRegistrationReviewAvailability')
            : translate('noRegistrationApproval')}
        </p>
      ))}
      {!plan.tests_requiring_review.total && (
        <p>{translate('noTestRequiresReviewByWithdrawalOrAbsence')}</p>
      )}
      <Pagination
        label={translate('tests')}
        page={testPage}
        total={plan.tests_requiring_review.total}
        onPage={onTestPage}
      />
      <label>
        <input
          type="checkbox"
          checked={confirmed}
          disabled={blocked || busy || !!error}
          onChange={(e) => {
            setConfirmed(e.target.checked)
            setInstruction(null)
          }}
        />{' '}
        {translate('iVeFullyReviewedTheFateLicenseDiff')}
      </label>
      <button
        className="button primary"
        disabled={!confirmed || blocked || busy || !!error}
        onClick={() => void validate()}
      >
        {busy ? translate('revalidating') : translate('validateLocalInstruction')}
      </button>
      {error && <Failure error={error} />}
      {error && <p>{translate('confirmationDiscardedReloadAndReviewAnExistingPlan')}</p>}
      {instruction && confirmed && (
        <div role="status">
          <p>{translate('validatedInstructionPublicationNotYetAppliedByThis')}</p>
          <pre>{instruction.command}</pre>
          <p>{instruction.limitation}</p>
        </div>
      )}
    </section>
  )
}
