import { countMessage, translate } from './i18n'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Download, ShieldCheck } from 'lucide-react'
import { CoverageFilters, runOptions, useCoverageFilters } from './CoverageFilters'
import { ScopeChanges } from './ScopeChanges'
import { AttackDomainView } from './AttackDomainView'
import {
  api,
  Badge,
  date,
  downloadFile,
  Failure,
  Loading,
  PageHeading,
  Panel,
  TableScroll,
  useAction,
  useData,
} from './lib'
import type { Comparison, Coverage } from './types'
import { EnvironmentComparison } from './EnvironmentComparison'

export function CoveragePage() {
  return (
    <AttackDomainView>
      <EnterpriseCoverage />
    </AttackDomainView>
  )
}

function EnterpriseCoverage() {
  const filters = useCoverageFilters(),
    data = useData<Coverage>(`/coverage?${filters.query}`, 5000),
    runs = useQuery({
      queryKey: ['coverage-runs', filters.query],
      queryFn: () => runOptions(filters.query),
      retry: 1,
    }),
    [before, setBefore] = useState(''),
    [after, setAfter] = useState(''),
    [comparison, setComparison] = useState<Comparison | null>(null),
    { busy, run } = useAction()
  const reset = () => {
    setBefore('')
    setAfter('')
    setComparison(null)
  }
  const c = data.data,
    mismatch = !!(c?.scope_sha256 && runs.data && runs.data.scope_sha256 !== c.scope_sha256),
    locked =
      busy ||
      !!data.error ||
      filters.dirty ||
      data.isFetching ||
      runs.isFetching ||
      !!runs.error ||
      mismatch,
    exportLocked = busy || !!data.error || filters.dirty || data.isFetching || !c?.scope_sha256
  return (
    <>
      <PageHeading
        eyebrow={translate('observateDetectorImproved')}
        title={translate('detectionCoverage')}
        description={translate('indicatorsPerPeriodAndReleaseWithExplicitDenominators')}
      />
      <CoverageFilters filters={filters} busy={busy} onChange={reset} onApply={reset} />
      {data.isLoading ? (
        <Loading />
      ) : data.error ? (
        <Failure error={data.error} />
      ) : (
        c && (
          <>
            <div className="stats-grid">
              <div className="metric">
                <span>{translate('techniquesInTheReferenceCatalogue')}</span>
                <strong>{c.catalogued_techniques ?? '—'}</strong>
                <p>
                  {c.selection?.evaluation_catalog
                    ? translate('enterpriseV2', c.selection.evaluation_catalog.version)
                    : translate('unregisteredVersionInLegacy')}
                </p>
              </div>
              <div className="metric">
                <span>{translate('techniquesEvaluatedInTheReference')}</span>
                <strong>{c.evaluated_techniques ?? '—'}</strong>
                <p>
                  {c.historical_evaluated_techniques ?? c.evaluated_techniques}{' '}
                  {translate('idsReferencedInTheCutoutResults')}
                </p>
              </div>
              <div className="metric metric-accent">
                <span>{translate('detectedValidTestsClipping')}</span>
                <strong>
                  {c.outcomes.DETECTED ?? 0} / {c.valid_tests}
                </strong>
                <p>
                  {c.detected_percentage === null
                    ? translate('noValidDenominator')
                    : translate('inScope', c.detected_percentage)}
                </p>
              </div>
              <div className="metric">
                <span>{translate('incomplete')}</span>
                <strong>{c.outcomes.INCONCLUSIVE ?? 0}</strong>
                <p>{translate('excludedFromDetectionRate')}</p>
              </div>
            </div>
            <div className="notice">
              <ShieldCheck size={19} />
              <div>
                {c.scope}
                <p>
                  {c.denominator}. {c.limitation}
                </p>
              </div>
            </div>
            <Panel
              title={translate('scopeAndExport')}
              subtitle={translate('theReportCapturesASnapshotOnExportNew')}
            >
              <div className="analysis-export-body">
                <p>
                  {countMessage('executionsInScope', c.total_runs)} ·{' '}
                  {countMessage('completedTests', c.completed_tests)} · {c.unversioned_runs ?? 0}{' '}
                  {translate('executionsWithoutRegisteredVersion')}
                </p>
                <p className="muted-text">
                  {translate('snapshotConsulted')}{' '}
                  {c.snapshot_at ? date(c.snapshot_at) : translate('notReported')}{' '}
                  {translate('inclusiveStartExclusiveEnd')}
                </p>
                <div className="inline-actions">
                  {(['pdf', 'html', 'json'] as const).map((format) => (
                    <button
                      key={format}
                      className="button"
                      disabled={exportLocked}
                      onClick={() =>
                        void run(
                          () =>
                            downloadFile(
                              `/coverage/report?${filters.query}&expected_scope_sha256=${c.scope_sha256}&format=${format}`,
                              `aegis-coverage-${c.scope_sha256?.slice(0, 12)}.${format}`,
                            ),
                          translate('cutExported'),
                        )
                      }
                    >
                      <Download size={15} />
                      {translate('exportClipping')} {format.toUpperCase()}
                    </button>
                  ))}
                </div>
                <details className="scope-details">
                  <summary>{translate('inspectClippingStatesAndDenominators')}</summary>
                  <pre>
                    {JSON.stringify(
                      {
                        selection: c.selection,
                        scope_sha256: c.scope_sha256,
                        run_states: c.run_states,
                        denominator: c.denominator,
                      },
                      null,
                      2,
                    )}
                  </pre>
                </details>
              </div>
            </Panel>
          </>
        )
      )}
      <Panel
        title={translate('comparisonBetweenExecutions')}
        subtitle={translate('chooseTwoCompletedExecutionsOfTheSameCampaign')}
      >
        {runs.error && <Failure error={runs.error} />}
        {mismatch && (
          <div className="notice warning">
            {translate('theCatalogReferenceChangedBetweenIndicatorsAndOptions')}
          </div>
        )}
        {runs.isLoading && <Loading />}
        <form
          className="comparison-form"
          onSubmit={(e) => {
            e.preventDefault()
            void run(async () => {
              const result = await api<Comparison>(
                `/coverage/compare?before=${before}&after=${after}`,
              )
              if (result.before_id !== before || result.after_id !== after)
                throw new Error(translate('comparativeResponseIncompatibleWithSelection'))
              setComparison(result)
            }, translate('comparisonLoaded'))
          }}
        >
          <label>
            {translate('previousExecution')}
            <select
              required
              disabled={locked}
              value={before}
              onChange={(e) => {
                setBefore(e.target.value)
                setAfter('')
                setComparison(null)
              }}
            >
              <option value="">{translate('selectAnExecution')}</option>
              {runs.data?.items.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.id.slice(0, 8)} · {date(r.created_at)}
                </option>
              ))}
            </select>
          </label>
          <ArrowRight size={20} />
          <label>
            {translate('currentExecution')}
            <select
              required
              disabled={locked}
              value={after}
              onChange={(e) => {
                setAfter(e.target.value)
                setComparison(null)
              }}
            >
              <option value="">{translate('selectAnExecution')}</option>
              {runs.data?.items
                .filter(
                  (r) =>
                    r.id !== before &&
                    r.campaign_id ===
                      runs.data?.items.find((item) => item.id === before)?.campaign_id,
                )
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.id.slice(0, 8)} · {date(r.created_at)}
                  </option>
                ))}
            </select>
          </label>
          <button
            className="button primary"
            disabled={locked || !before || !after || before === after}
          >
            {translate('compareExecutions')}
          </button>
        </form>
        {comparison && !data.error && !runs.error && !mismatch && !filters.dirty && (
          <>
            <div className={`notice ${comparison.comparable ? '' : 'warning'}`}>
              {comparison.comparable
                ? translate('equivalentSettingsComparisonOfTheSameScope')
                : translate('unconfirmedEquivalenceReviewDifferencesUnknownContextOrPartial')}
            </div>
            <div className="inline-actions">
              {(['pdf', 'html', 'json'] as const).map((format) => (
                <button
                  key={format}
                  className="button"
                  disabled={locked}
                  onClick={() =>
                    void run(
                      () =>
                        downloadFile(
                          `/coverage/compare/report?before=${comparison.before_id}&after=${comparison.after_id}&format=${format}`,
                          `aegis-comparison-${comparison.before_id.slice(0, 8)}-${comparison.after_id.slice(0, 8)}.${format}`,
                        ),
                      translate('exportedComparison'),
                    )
                  }
                >
                  <Download size={15} />
                  {translate('exportComparison')} {format.toUpperCase()}
                </button>
              ))}
            </div>
            <TableScroll label={translate('comparisonByTest')}>
              <thead>
                <tr>
                  <th scope="col">{translate('test')}</th>
                  <th scope="col">{translate('previous')}</th>
                  <th scope="col">{translate('current')}</th>
                  <th scope="col">{translate('change')}</th>
                </tr>
              </thead>
              <tbody>
                {comparison.tests.map((t) => (
                  <tr key={t.test_id}>
                    <td>{t.test_id}</td>
                    <td>
                      <Badge value={t.before} />
                    </td>
                    <td>
                      <Badge value={t.after} />
                    </td>
                    <td>{t.changed ? translate('changedResult') : translate('noChange')}</td>
                  </tr>
                ))}
              </tbody>
            </TableScroll>
            <p className="mono muted-text comparison-context">
              {translate('executions2')} {comparison.before_id} → {comparison.after_id}
            </p>
            <ScopeChanges changes={comparison.scope_changes} />
            <details className="scope-details">
              <summary>{translate('inspectSettingsRulesAndEnvironment')}</summary>
              <pre>
                {JSON.stringify(
                  {
                    antes: comparison.before_scope,
                    depois: comparison.after_scope,
                    comparability_reasons: comparison.comparability_reasons,
                  },
                  null,
                  2,
                )}
              </pre>
            </details>
          </>
        )}
      </Panel>
      <EnvironmentComparison />
      {c && !data.error && (
        <Panel
          title={translate('observedLacunas')}
          subtitle={translate('onlyResultsOfTheCutOffAppliedCategories')}
        >
          <div className="gap-grid">
            {['OBSERVED_NOT_ALERTED', 'NO_TELEMETRY', 'INCONCLUSIVE'].map((s) => (
              <div key={s}>
                <Badge value={s} />
                <strong>{c.outcomes[s] ?? 0}</strong>
                <p>
                  {s === 'OBSERVED_NOT_ALERTED'
                    ? translate('reviewTheExpectedRuleAndRepeatAfterApproved')
                    : s === 'NO_TELEMETRY'
                      ? translate('checkInstrumentationAndCollectionAvailability')
                      : translate('restoreTheDataSourceToGetAReliable')}
                </p>
              </div>
            ))}
          </div>
        </Panel>
      )}
    </>
  )
}
