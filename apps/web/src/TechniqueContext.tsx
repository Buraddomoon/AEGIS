import { countMessage, translate } from './i18n'
import { Go } from './lib'
import type { CatalogReference } from './types'

interface CatalogNode {
  id: string
  name: string
  reference: string
  revoked: boolean
  deprecated: boolean
}
interface Relationship {
  stix_id: string
  revoked: boolean
  deprecated: boolean
}
interface Relative {
  technique: CatalogNode
  relationship: Relationship | null
}
export interface TechniqueCatalogContext {
  status: 'available' | 'not_provided' | 'legacy_unavailable' | 'technique_absent'
  catalog: CatalogReference
  document_format: string
  parent: Relative | null
  children: Relative[]
  telemetry: {
    relationship: Relationship
    strategy?: CatalogNode
    analytic?: CatalogNode
    component?: CatalogNode
    data_source?: CatalogNode | null
    log_source?: { name: string; channel: string }
  }[]
}
export interface ObservedTelemetry {
  execution_id: string
  run_id: string
  synthetic: boolean
  catalog_release_id: string | null
  catalog_version: string | null
  outcome: string
  collection_complete: boolean
  sources: { source: string; kind: string; synthetic: boolean; event_count: number }[]
}
const statusLabels = {
  get legacy_unavailable() {
    return translate('theLegacySnapshotDoesNotPreserveTelemetryReferences')
  },
  get technique_absent() {
    return translate('thisTechniqueIsOutsideTheCurrentReleaseThere')
  },
  get not_provided() {
    return translate('theReleaseDoesNotProvideTelemetryRelationsFor')
  },
  get available() {
    return translate('referencesForPlanningNoConnectedSourceOrCollection')
  },
}
function retirement(node: { revoked: boolean; deprecated: boolean }) {
  return node.revoked ? ' · Revogada' : node.deprecated ? ' · Descontinuada' : ''
}
function OfficialReference({ node, label }: { node: CatalogNode; label: string }) {
  return (
    <div>
      {label}:{' '}
      <a className="text-link" href={node.reference} target="_blank" rel="noreferrer">
        {node.id} · {node.name}
      </a>
      {retirement(node)}
    </div>
  )
}
export function TechniqueContext({
  context,
  observations,
  mode,
  onNavigate,
}: {
  context?: TechniqueCatalogContext
  observations?: ObservedTelemetry[]
  mode: string
  onNavigate: (id: string) => void
}) {
  function relative(item: Relative) {
    return (
      <li key={item.technique.id}>
        <button className="text-link" onClick={() => onNavigate(item.technique.id)}>
          {item.technique.id} · {item.technique.name}
        </button>
        {retirement(item.technique)}
        {item.relationship && retirement(item.relationship)}
      </li>
    )
  }
  return (
    <>
      <section aria-label={translate('officialRelationsAttCk')} className="technique-context">
        <h3>{translate('officialRelationsAttCk')}</h3>
        {context ? (
          <>
            <p className="muted-text">
              {translate('enterpriseV')}
              {context.catalog.version} {translate('release2')} {context.catalog.release_id}
            </p>
            <h4>{translate('parentTechnique')}</h4>
            {context.parent ? (
              <ul>{relative(context.parent)}</ul>
            ) : (
              <p>{translate('noFatherTechniqueRegisteredInThisRelease')}</p>
            )}
            <h4>{translate('subtechniques')}</h4>
            {context.children.length ? (
              <ul>{context.children.map(relative)}</ul>
            ) : (
              <p>{translate('noSubtechnicsRegisteredInThisRelease')}</p>
            )}
            <p className="muted-text">
              {translate('navigateKeepsTheModeAndReleaseSelectedCoverage')}
            </p>
            <h3>{translate('referenceTelemetryInTheCatalogue')}</h3>
            <p className="notice">{statusLabels[context.status]}</p>
            {context.telemetry.length > 0 && (
              <details>
                <summary>
                  {translate('consult')} {context.telemetry.length}{' '}
                  {translate('officialReferencePaths')}
                </summary>
                <ol className="telemetry-paths">
                  {context.telemetry.map((row, i) => (
                    <li key={i}>
                      {row.strategy && (
                        <OfficialReference label={translate('strategy')} node={row.strategy} />
                      )}
                      {row.analytic && (
                        <OfficialReference label={translate('analytical')} node={row.analytic} />
                      )}
                      {row.component && (
                        <OfficialReference label={translate('component')} node={row.component} />
                      )}
                      {row.data_source && (
                        <OfficialReference label={translate('source')} node={row.data_source} />
                      )}
                      {row.log_source ? (
                        <p>
                          {translate('log')} {row.log_source.name} {translate('channel')}{' '}
                          {row.log_source.channel || translate('notReported2')}
                        </p>
                      ) : (
                        <p>{translate('nameLogChannelNotReportedOnThisPath')}</p>
                      )}
                      <small>
                        {translate('link')} {row.relationship.stix_id}
                        {retirement(row.relationship)}
                      </small>
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </>
        ) : (
          <p className="notice warning">{translate('catalogContextNotAvailableInThisReply')}</p>
        )}
      </section>
      <section
        aria-label={translate('telemetryRecordedInExecutions')}
        className="technique-context"
      >
        <h3>
          {translate('telemetryRecordedInExecutions2')}{' '}
          {mode === 'demo' ? translate('syntheticDemo') : translate('realLinux')}
        </h3>
        <p>{translate('upToReviewsCompletedInThisModeWith')}</p>
        {!observations ? (
          <p>{translate('telemetrySummaryUnavailableInThisResponse')}</p>
        ) : observations.length === 0 ? (
          <p>{translate('noEvaluationCompletedInThisMode')}</p>
        ) : (
          observations.map((row) => (
            <div className="telemetry-observation" key={row.execution_id}>
              <p>
                {row.synthetic ? translate('synthetic2') : translate('real2')} ·{' '}
                {row.catalog_release_id && row.catalog_version
                  ? translate('enterpriseVRelease', row.catalog_version, row.catalog_release_id)
                  : translate('unregisteredCatalogueVersion')}
              </p>
              {row.sources.length ? (
                <ul>
                  {row.sources.map((source, i) => (
                    <li key={i}>
                      {source.source} · {source.kind} · {countMessage('events', source.event_count)}{' '}
                      {source.synthetic ? translate('synthetic4') : translate('real')}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>{translate('noEventsRecordedInThisReview')}</p>
              )}
              <p>
                {translate('collection')}{' '}
                {row.collection_complete ? translate('complete') : translate('incomplete2')}{' '}
                {translate('result')} {row.outcome}
              </p>
              <Go to={`executions/${row.run_id}`}>{translate('evidenceOfExecution')}</Go>
            </div>
          ))
        )}
      </section>
    </>
  )
}
