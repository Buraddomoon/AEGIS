import { countMessage, translate } from './i18n'
import { useState } from 'react'
import { lifecycleLabels } from './AttackCatalog'
import { messages, number, statusLabel } from './i18n'
import { Badge, Empty, Failure, Loading, PageHeading, Panel, TableScroll, useData } from './lib'
import type { CatalogLifecycle } from './types'

const { catalog, ics } = messages
const endpoint = '/catalog/attack/ics'
const domain = 'ics-attack'

interface Release {
  domain: typeof domain
  release_id: string
  version: string
  profile: string
  source_url: string
  source_commit: string
  source_sha256: string
  license_sha256: string
  license_url: string
  copyright: string
}

interface Tactic {
  id: string
  slug: string
  name: string
}

interface ReleaseOption extends Release {
  tactics: Tactic[]
  platforms: string[]
}

interface IcsTechnique {
  id: string
  name: string
  tactics: string[]
  platforms: string[]
  parent_id: string | null
  lifecycle: Exclude<CatalogLifecycle, 'absent'>
  coverage: 'NOT_TESTED' | null
}

interface Filters {
  q: string
  tactic: string
  platform: string
  lifecycle: string
}

interface Snapshot {
  selection: Filters & { domain: typeof domain; release_id: string }
  release: Release
  scope_sha256: string
  snapshot_sha256: string
  tactics: Tactic[]
  items: IcsTechnique[]
  counts: {
    matching_references: number
    catalogued_techniques: number
    evaluated_techniques: number
    valid_tests: number
    detected_percentage: null
  }
}

const initialFilters: Filters = { q: '', tactic: '', platform: '', lifecycle: 'active' }

export default function IcsAttack({ matrix }: { matrix: boolean }) {
  const releases = useData<{ items: ReleaseOption[] }>(endpoint + '/releases')
  const [selected, select] = useState('')
  const entries = releases.data?.items ?? []
  const release = selected ? entries.find((entry) => entry.release_id === selected) : entries[0]
  return (
    <>
      <PageHeading
        eyebrow={catalog.matrixEyebrow}
        title={matrix ? ics.matrixTitle : ics.coverageTitle}
        description={ics.description}
      />
      {releases.isLoading ? (
        <Loading />
      ) : releases.error ? (
        <Failure error={releases.error} />
      ) : !release ? (
        <Empty title={ics.noRelease} />
      ) : (
        <>
          <div className="toolbar">
            <select
              aria-label={ics.release}
              value={release.release_id}
              onChange={(e) => select(e.target.value)}
            >
              {entries.map((entry) => (
                <option value={entry.release_id} key={entry.release_id}>
                  {translate('icsV')}
                  {entry.version}
                </option>
              ))}
            </select>
          </div>
          <IcsSnapshot key={release.release_id} release={release} matrix={matrix} />
        </>
      )}
    </>
  )
}

const techniqueUrl = (id: string) => `https://attack.mitre.org/techniques/${id.replace('.', '/')}/`

function IcsSnapshot({ release, matrix }: { release: ReleaseOption; matrix: boolean }) {
  const [draft, setDraft] = useState(initialFilters),
    [applied, apply] = useState(initialFilters)
  const query = new URLSearchParams({ domain, release_id: release.release_id, ...applied })
  const data = useData<Snapshot>(`${endpoint}/coverage?${query}`)
  const snapshot = data.data
  const update = (key: keyof Filters, value: string) => setDraft({ ...draft, [key]: value })
  return (
    <>
      <form
        className="toolbar ics-filters"
        aria-label={ics.filters}
        onSubmit={(event) => {
          event.preventDefault()
          apply(draft)
        }}
      >
        <input
          type="search"
          aria-label={catalog.searchTechnique}
          placeholder={catalog.techniquePlaceholder}
          value={draft.q}
          maxLength={100}
          onChange={(e) => update('q', e.target.value)}
        />
        <select
          aria-label={catalog.tacticFilter}
          value={draft.tactic}
          onChange={(e) => update('tactic', e.target.value)}
        >
          <option value="">{catalog.tacticsAll}</option>
          {release.tactics.map((tactic) => (
            <option key={tactic.id} value={tactic.slug}>
              {tactic.name}
            </option>
          ))}
        </select>
        <select
          aria-label={catalog.platformFilter}
          value={draft.platform}
          onChange={(e) => update('platform', e.target.value)}
        >
          <option value="">{catalog.platformsAll}</option>
          {release.platforms.map((platform) => (
            <option key={platform}>{platform}</option>
          ))}
        </select>
        <select
          aria-label={catalog.lifecycleFilter}
          value={draft.lifecycle}
          onChange={(e) => update('lifecycle', e.target.value)}
        >
          <option value="active">{catalog.lifecycleActive}</option>
          <option value="revoked">{catalog.lifecycleRevoked}</option>
          <option value="deprecated">{catalog.lifecycleDeprecated}</option>
          <option value="all">{catalog.lifecycleAll}</option>
        </select>
        <button className="button" type="submit">
          {ics.apply}
        </button>
      </form>
      {data.isLoading ? (
        <Loading />
      ) : data.error ? (
        <Failure error={data.error} />
      ) : (
        snapshot && (
          <>
            <div className="stats-grid" aria-label={ics.indicators}>
              <div className="metric">
                <span>{ics.activeReferences}</span>
                <strong>{number(snapshot.counts.catalogued_techniques)}</strong>
                <p>{countMessage('references', snapshot.counts.matching_references)}</p>
              </div>
              <div className="metric">
                <span>{ics.evaluated}</span>
                <strong>{number(snapshot.counts.evaluated_techniques)}</strong>
                <p>{countMessage('validTests', snapshot.counts.valid_tests)}</p>
              </div>
              <div className="metric">
                <span>{ics.detectionRate}</span>
                <strong>{messages.common.unavailable}</strong>
                <p>{ics.noDenominator}</p>
              </div>
            </div>
            <details className="catalog-identifiers ics-snapshot">
              <summary>{ics.snapshot}</summary>
              <p>
                {snapshot.release.copyright}{' '}
                <a
                  className="text-link"
                  href={snapshot.release.license_url}
                  target="_blank"
                  rel="noreferrer"
                >
                  {ics.license}
                </a>
              </p>
              <pre>
                {JSON.stringify(
                  {
                    selection: snapshot.selection,
                    release: snapshot.release,
                    scope_sha256: snapshot.scope_sha256,
                    snapshot_sha256: snapshot.snapshot_sha256,
                  },
                  null,
                  2,
                )}
              </pre>
            </details>
            {!snapshot.items.length ? (
              <Empty title={catalog.noMatchingTechniques} />
            ) : matrix && snapshot.selection.lifecycle === 'active' ? (
              <IcsMatrix snapshot={snapshot} />
            ) : (
              <IcsTable snapshot={snapshot} />
            )}
          </>
        )
      )}
    </>
  )
}

function IcsMatrix({ snapshot }: { snapshot: Snapshot }) {
  return (
    <div className="attack-matrix" role="region" aria-label={ics.matrixRegion} tabIndex={0}>
      {snapshot.tactics
        .filter((t) => !snapshot.selection.tactic || t.slug === snapshot.selection.tactic)
        .map((tactic) => {
          const items = snapshot.items.filter((entry) => entry.tactics.includes(tactic.slug))
          return (
            <div className="tactic-column" key={tactic.id}>
              <header>
                <strong>{tactic.name}</strong>
                <small>{countMessage('techniques', items.length)}</small>
              </header>
              {items.map((entry) => (
                <a
                  className="technique-cell"
                  key={entry.id}
                  href={techniqueUrl(entry.id)}
                  target="_blank"
                  rel="noreferrer"
                >
                  <code>{entry.id}</code>
                  <span>
                    {entry.parent_id ? '↳ ' : ''}
                    {entry.name}
                  </span>
                  {entry.coverage && <small>{statusLabel(entry.coverage)}</small>}
                </a>
              ))}
            </div>
          )
        })}
    </div>
  )
}

function IcsTable({ snapshot }: { snapshot: Snapshot }) {
  const tactics = new Map(snapshot.tactics.map((tactic) => [tactic.slug, tactic.name]))
  return (
    <Panel>
      <TableScroll label={ics.references}>
        <thead>
          <tr>
            <th scope="col">{messages.common.id}</th>
            <th scope="col">{catalog.technique}</th>
            <th scope="col">{catalog.tactics}</th>
            <th scope="col">{catalog.catalogStatus}</th>
            <th scope="col">{catalog.coverage}</th>
          </tr>
        </thead>
        <tbody>
          {snapshot.items.map((entry) => (
            <tr key={entry.id}>
              <td>
                <a
                  className="text-link"
                  href={techniqueUrl(entry.id)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {entry.id}
                </a>
              </td>
              <td>{entry.name}</td>
              <td>
                {entry.tactics.map((t) => tactics.get(t)).join(', ') || messages.common.unavailable}
              </td>
              <td>{lifecycleLabels[entry.lifecycle]}</td>
              <td>
                {entry.coverage ? <Badge value={entry.coverage} /> : catalog.coverageNotApplicable}
              </td>
            </tr>
          ))}
        </tbody>
      </TableScroll>
    </Panel>
  )
}
