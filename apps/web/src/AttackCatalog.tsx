import { countMessage, translate } from './i18n'
import { useState } from 'react'
import { ExternalLink, History } from 'lucide-react'
import { api, date, Empty, Failure, Loading, Modal, Panel, useData } from './lib'
import { messages } from './i18n'
import type {
  CatalogLifecycle,
  CatalogReference,
  CatalogRelease,
  CatalogStatus,
  Page,
  Technique,
} from './types'

export const lifecycleLabels: Record<CatalogLifecycle, string> = messages.lifecycle
export interface TechniquePage extends Page<Technique> {
  catalog: CatalogReference
  catalog_release_id: string
}

// A matrix spans pages; never combine results from different published releases.
export async function loadTechniques(mode: string, lifecycle: string): Promise<TechniquePage> {
  let first: TechniquePage | null = null
  const items: Technique[] = [],
    seen = new Set<string>()
  for (let page = 0; page < 100; page++) {
    const expected: string = first ? `&catalog_release_id=${first.catalog_release_id}` : ''
    const result: TechniquePage = await api<TechniquePage>(
      `/techniques?limit=1000&offset=${items.length}&mode=${mode}&lifecycle=${lifecycle}${expected}`,
    )
    if (
      !/^[a-f0-9]{64}$/.test(result.catalog_release_id ?? '') ||
      result.catalog?.release_id !== result.catalog_release_id ||
      !Array.isArray(result.items) ||
      !Number.isInteger(result.total) ||
      result.total < 0 ||
      result.total > 100_000
    ) {
      throw new Error(translate('catalogMetadataUnavailableOrIncompatible'))
    }
    if (
      first &&
      (result.catalog_release_id !== first.catalog_release_id || result.total !== first.total)
    ) {
      throw new Error(translate('catalogChangedDuringConsultationReloadResults'))
    }
    first ??= result
    for (const technique of result.items) {
      if (seen.has(technique.id)) throw new Error(translate('pageOfTheInconsistentCatalogue'))
      seen.add(technique.id)
      items.push(technique)
    }
    if (items.length === first.total) return { ...first, items }
    if (!result.items.length || items.length > first.total)
      throw new Error(translate('catalogueReceivedIsIncomplete'))
  }
  throw new Error(translate('catalogExceedsTheLimitOfThisView'))
}

export function AttackCatalogStatus({
  expectedRelease,
  onRefresh,
}: {
  expectedRelease: string
  onRefresh: () => void
}) {
  const data = useData<CatalogStatus>('/catalog/attack'),
    [history, setHistory] = useState(false)
  if (data.isLoading) return <Loading />
  if (data.error) return <Failure error={data.error} />
  const current = data.data?.current,
    counts = data.data?.counts
  if (!current || !counts)
    return <div className="notice warning">{translate('cataloguePendingStartupAndReview')}</div>
  if (current.id !== expectedRelease)
    return (
      <div className="notice warning">
        {translate('theCatalogSChanged')}{' '}
        <button className="text-link" onClick={onRefresh}>
          {translate('reloadQuery')}
        </button>
      </div>
    )
  return (
    <>
      <Panel className="catalog-provenance">
        <div>
          <div className="eyebrow">{translate('verssionatedCatalogue')}</div>
          <strong>
            {translate('enterpriseV')}
            {current.dataset_version}
          </strong>
          <p className="muted-text">
            {counts.active} {translate('active3')} {counts.revoked} {translate('repealed3')}{' '}
            {counts.deprecated} {translate('discontinued2')} {counts.absent}{' '}
            {translate('outOfCurrentVersion')}
          </p>
          <p className="muted-text">
            {current.provenance === 'official_commit'
              ? translate('officialSourceSetByCommit')
              : translate('initialSnapshotDistributedActiveTechniquesOnlyNonRegistered')}{' '}
            {translate('registeredIn')} {date(current.created_at)}
          </p>
          <details className="catalog-identifiers">
            <summary>{translate('originAndIntegrity')}</summary>
            <dl>
              <dt>{translate('releaseNoGis')}</dt>
              <dd>
                <code>{current.id}</code>
              </dd>
              <dt>{translate('fontCommit')}</dt>
              <dd>
                <code>{current.source_commit ?? translate('notRecordedInInitialSnapshot')}</code>
              </dd>
              <dt>{translate('sha256OfBundle')}</dt>
              <dd>
                <code>{current.source_sha256}</code>
              </dd>
              <dt>{translate('sha256OfTheLicence')}</dt>
              <dd>
                <code>{current.license_sha256}</code>
              </dd>
            </dl>
            <a className="text-link" href={current.source_url} target="_blank" rel="noreferrer">
              {translate('officialSourceStix')} <ExternalLink size={14} />
            </a>
          </details>
        </div>
        <button className="button" onClick={() => setHistory(true)}>
          <History size={16} />
          {translate('catalogHistory')}
        </button>
      </Panel>
      {history && <CatalogHistory onClose={() => setHistory(false)} />}
    </>
  )
}

function CatalogHistory({ onClose }: { onClose: () => void }) {
  const [page, setPage] = useState(0),
    [selected, setSelected] = useState<CatalogRelease | null>(null)
  const data = useData<Page<CatalogRelease>>(
    `/catalog/attack/releases?limit=20&offset=${page * 20}`,
  )
  return (
    <Modal title={translate('catalogHistoryAttCk')} onClose={onClose}>
      {selected ? (
        <>
          <button className="button" onClick={() => setSelected(null)}>
            {translate('backToReleases')}
          </button>
          <HistoricalSnapshot release={selected} />
        </>
      ) : data.isLoading ? (
        <Loading />
      ) : data.error ? (
        <Failure error={data.error} />
      ) : (
        <>
          <p className="muted-text">{translate('aCatalogueChangeDoesNotRewritePreviousScopes')}</p>
          {data.data?.items.map((release) => (
            <div className="catalog-history-row" key={release.id}>
              <div>
                <strong>
                  {translate('enterpriseV')}
                  {release.dataset_version}
                </strong>
                <p>
                  {release.provenance === 'official_commit'
                    ? translate('officialCommitFixed')
                    : translate('startSnapshot')}{' '}
                  · {date(release.created_at)}
                </p>
                <code>{release.id.slice(0, 12)}</code>
              </div>
              <button className="button" onClick={() => setSelected(release)}>
                {translate('inspectSnapshot')}
              </button>
            </div>
          ))}
          {!data.data?.items.length && <Empty title={translate('noReleaseRegistered')} />}
          <div className="pagination">
            <button className="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
              {translate('previous')}
            </button>
            <span>
              {translate('page2')} {page + 1}
            </span>
            <button
              className="button"
              disabled={(page + 1) * 20 >= (data.data?.total ?? 0)}
              onClick={() => setPage(page + 1)}
            >
              {translate('next')}
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}

function HistoricalSnapshot({ release }: { release: CatalogRelease }) {
  const [query, setQuery] = useState(''),
    [page, setPage] = useState(0)
  const data = useData<Page<Pick<Technique, 'id' | 'name' | 'revoked' | 'deprecated'>>>(
    `/catalog/attack/releases/${release.id}/techniques?q=${encodeURIComponent(query)}&limit=50&offset=${page * 50}`,
  )
  return (
    <>
      <h3>
        {translate('enterpriseV')}
        {release.dataset_version} · {release.id.slice(0, 12)}
      </h3>
      <p className="muted-text">{translate('statusOfMetadataInThatReleaseThisInventory')}</p>
      <input
        aria-label={translate('searchInHistoricalSnapshot')}
        placeholder={translate('nameOrId')}
        maxLength={100}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setPage(0)
        }}
      />
      {data.isLoading ? (
        <Loading />
      ) : data.error ? (
        <Failure error={data.error} />
      ) : (
        <>
          <p className="muted-text">{countMessage('references', data.data?.total ?? 0)}</p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{translate('id')}</th>
                  <th>{translate('technique')}</th>
                  <th>{translate('statusInThisRelease')}</th>
                </tr>
              </thead>
              <tbody>
                {data.data?.items.map((t) => (
                  <tr key={t.id}>
                    <td>{t.id}</td>
                    <td>{t.name}</td>
                    <td>
                      {t.revoked
                        ? translate('repealed')
                        : t.deprecated
                          ? translate('discontinued')
                          : translate('active')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!data.data?.items.length && (
            <Empty title={translate('noTechniquesInThisHistoricalFilter')} />
          )}
          <div className="pagination">
            <button className="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
              {translate('previous')}
            </button>
            <span>
              {translate('page2')} {page + 1}
            </span>
            <button
              className="button"
              disabled={(page + 1) * 50 >= (data.data?.total ?? 0)}
              onClick={() => setPage(page + 1)}
            >
              {translate('next')}
            </button>
          </div>
        </>
      )}
    </>
  )
}
