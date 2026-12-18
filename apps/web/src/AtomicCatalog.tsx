import { translate } from './i18n'
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api, date, Empty, Failure, Loading, Modal, Panel, useData } from './lib'
import type { Page, User } from './types'

type ReviewStatus = 'pending' | 'reviewed' | 'rejected'
interface Source {
  document_id: string
  source_commit: string
  source_sha256: string
  source_path: string
  source_url: string
  provenance: 'operator_supplied'
  imported_at: string
  imported_by: string
}
interface Entry {
  id: string
  guid: string
  name: string
  technique_id: string
  platforms: string[]
  attack_mapping_status: string
  source: Source
  review_status: ReviewStatus
  review_sequence: number
  executable: false
  approved: false
  available_for_new_scope: false
}
interface Review {
  id: string
  sequence: number
  decision: ReviewStatus
  note: string
  created_at: string
  reviewed_by: string
}
interface Detail extends Entry {
  description: string
  dependencies: { description: string; has_prereq: boolean; has_setup: boolean }[]
  dependency_executor: string
  input_arguments: Record<string, { type: string; description: string; has_default: boolean }>
  executor: string
  has_cleanup: boolean
  elevation_required: boolean
  latest_review: Review | null
}
const reviewLabels = {
  get pending() {
    return translate('reviewPending')
  },
  get reviewed() {
    return translate('reviewedMetadata')
  },
  get rejected() {
    return translate('metadataRejected')
  },
}
const mappingLabels: Record<string, string> = {
  get active() {
    return translate('activatedInCatalogueAttCk')
  },
  get revoked() {
    return translate('repealed')
  },
  get deprecated() {
    return translate('discontinued')
  },
  get absent() {
    return translate('absentFromTheCurrentRelease')
  },
  get unknown() {
    return translate('associationNotFoundInLocalCatalogAttCk')
  },
}
const limitation = () => translate('onlyMetadataDisabledExecutionReviewDoesNotAuthorize')

export function AtomicCatalog({ user }: { user: User }) {
  const [query, setQuery] = useState(''),
    [platform, setPlatform] = useState(''),
    [review, setReview] = useState(''),
    [filters, setFilters] = useState(''),
    [offset, setOffset] = useState(0),
    [selected, setSelected] = useState<string | null>(null),
    [importing, setImporting] = useState(false)
  const path = `/catalog/atomic?limit=20&offset=${offset}${filters}`,
    data = useData<Page<Entry>>(path)
  return (
    <>
      <Panel
        title={translate('catalogueAtomicVersion')}
        subtitle={limitation()}
        action={
          user.role === 'administrator' && (
            <button className="button primary" onClick={() => setImporting(true)}>
              {translate('importMetadataAtomic')}
            </button>
          )
        }
      >
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault()
            setSelected(null)
            setOffset(0)
            setFilters(
              `&q=${encodeURIComponent(query)}&platform=${encodeURIComponent(platform)}&review_status=${review}`,
            )
          }}
        >
          <label>
            {translate('searchAtomic')}
            <input
              aria-label={translate('searchAtomic')}
              maxLength={100}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={translate('nameGuidTechnicalOrCommit')}
            />
          </label>
          <label>
            {translate('platformAtomic')}
            <input
              aria-label={translate('platformAtomic')}
              maxLength={40}
              value={platform}
              onChange={(e) => setPlatform(e.target.value)}
              placeholder={translate('linuxMacosWindows')}
            />
          </label>
          <label>
            {translate('review')}
            <select
              aria-label={translate('revisionAtomic')}
              value={review}
              onChange={(e) => setReview(e.target.value)}
            >
              <option value="">{translate('all')}</option>
              {Object.entries(reviewLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <button className="button" type="submit">
            {translate('filterAtomic')}
          </button>
          <button
            className="button"
            type="button"
            onClick={() => {
              setSelected(null)
              void data.refetch()
            }}
          >
            {translate('updateCatalogAtomic')}
          </button>
        </form>
        {data.isLoading ? (
          <Loading />
        ) : data.error ? (
          <Failure error={data.error} />
        ) : (
          <>
            <p>
              {data.data!.total} {translate('metadataAllImportedVersions')}
            </p>
            {!data.data!.items.length ? (
              <Empty title={translate('noMetadataAtomicFound')}>
                {translate('importARevisedYamlOrAdjustTheFilters')}
              </Empty>
            ) : (
              <div className="test-grid">
                {data.data!.items.map((entry) => (
                  <Panel key={entry.id} className="test-card">
                    <h3>{entry.name}</h3>
                    <p>
                      {entry.technique_id} · {entry.platforms.join(', ')}
                    </p>
                    <p>
                      {reviewLabels[entry.review_status]} {translate('notExecutable')}
                    </p>
                    <p>
                      {translate('commit')} <code>{entry.source.source_commit}</code>
                    </p>
                    <button className="button" onClick={() => setSelected(entry.id)}>
                      {translate('inspect')} {entry.name}
                    </button>
                  </Panel>
                ))}
              </div>
            )}
            <div className="toolbar">
              <button
                className="button"
                disabled={offset === 0}
                onClick={() => {
                  setSelected(null)
                  setOffset(Math.max(0, offset - 20))
                }}
              >
                {translate('previousPageAtomic')}
              </button>
              <span>
                {translate('page2')} {Math.floor(offset / 20) + 1}
              </span>
              <button
                className="button"
                disabled={offset + 20 >= data.data!.total}
                onClick={() => {
                  setSelected(null)
                  setOffset(offset + 20)
                }}
              >
                {translate('nextPageAtomic')}
              </button>
            </div>
          </>
        )}
      </Panel>
      {selected && !data.error && (
        <AtomicDetail key={selected} id={selected} user={user} onClose={() => setSelected(null)} />
      )}
      {importing && <AtomicImport onClose={() => setImporting(false)} />}
    </>
  )
}

function AtomicImport({ onClose }: { onClose: () => void }) {
  const [commit, setCommit] = useState(''),
    [sha, setSha] = useState(''),
    [content, setContent] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<Error | null>(null),
    cache = useQueryClient()
  return (
    <Modal title={translate('importMetadataAtomic')} onClose={onClose}>
      <p>{translate('aYamlUtfFileUpToKibUp')}</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          setError(null)
          setBusy(true)
          try {
            if (new TextEncoder().encode(content).length > 65536)
              throw new Error(translate('yamlExceedsKibUtf'))
            await api('/catalog/atomic/imports', {
              method: 'POST',
              body: JSON.stringify({ source_commit: commit, source_sha256: sha, content }),
            })
            await cache.invalidateQueries()
            onClose()
          } catch (err) {
            setError(err instanceof Error ? err : new Error(translate('importFailed')))
          } finally {
            setBusy(false)
          }
        }}
      >
        <label>
          {translate('officialCommitInformed')}
          <input
            aria-label={translate('officialCommitInformed')}
            required
            pattern="[a-f0-9]{40}"
            maxLength={40}
            value={commit}
            onChange={(e) => setCommit(e.target.value)}
          />
        </label>
        <label>
          {translate('yamlSha256')}
          <input
            aria-label={translate('yamlSha256')}
            required
            pattern="[a-f0-9]{64}"
            maxLength={64}
            value={sha}
            onChange={(e) => setSha(e.target.value)}
          />
        </label>
        <label>
          {translate('yamlAtomic')}
          <textarea
            aria-label={translate('yamlAtomic')}
            required
            maxLength={65536}
            rows={12}
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
        </label>
        {error && <Failure error={error} />}
        <button className="button primary" disabled={busy} type="submit">
          {busy ? 'Importando…' : translate('importMetadataOnly')}
        </button>
      </form>
    </Modal>
  )
}

function AtomicDetail({ id, user, onClose }: { id: string; user: User; onClose: () => void }) {
  const data = useData<Detail>(`/catalog/atomic/entries/${id}`),
    history = useData<Page<Review>>(`/catalog/atomic/entries/${id}/reviews?limit=20`),
    [note, setNote] = useState(''),
    [decision, setDecision] = useState('reviewed'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<Error | null>(null),
    cache = useQueryClient()
  const item = data.data
  return (
    <Modal title={translate('inspectMetadataAtomic')} onClose={onClose}>
      {data.isLoading ? (
        <Loading />
      ) : data.error ? (
        <Failure error={data.error} />
      ) : (
        item && (
          <>
            <h3>{item.name}</h3>
            <p className="notice">{limitation()}</p>
            <p>{item.description}</p>
            <dl className="atomic-identifiers">
              <dt>{translate('officialGuid')}</dt>
              <dd>{item.guid}</dd>
              <dt>{translate('associationAttCkDeclared')}</dt>
              <dd>
                {item.technique_id} ·{' '}
                {mappingLabels[item.attack_mapping_status] ?? translate('unknownStatus')}
              </dd>
              <dt>{translate('platformsDeclared')}</dt>
              <dd>{item.platforms.join(', ')}</dd>
              <dt>{translate('declaredExecutor')}</dt>
              <dd>{item.executor}</dd>
              <dt>{translate('declaredElevation')}</dt>
              <dd>{item.elevation_required ? translate('yes') : translate('no')}</dd>
              <dt>{translate('declaredCleanup')}</dt>
              <dd>
                {item.has_cleanup
                  ? translate('presentEfficacyNotVerified')
                  : translate('absentUnsecuredCleaning')}
              </dd>
              <dt>{translate('origin')}</dt>
              <dd>{translate('operatorInformedUpstreamAuthenticityNotVerified')}</dd>
              <dt>{translate('commit')}</dt>
              <dd>{item.source.source_commit}</dd>
              <dt>{translate('sha256Bytes')}</dt>
              <dd>{item.source.source_sha256}</dd>
              <dt>{translate('path')}</dt>
              <dd>{item.source.source_path}</dd>
              <dt>{translate('importedIn')}</dt>
              <dd>{date(item.source.imported_at)}</dd>
            </dl>
            <h4>{translate('declaredInputs')}</h4>
            {Object.entries(item.input_arguments).length ? (
              <ul>
                {Object.entries(item.input_arguments).map(([name, input]) => (
                  <li key={name}>
                    {name} ({input.type}): {input.description} ·{' '}
                    {input.has_default ? translate('defaultOmitted') : translate('noDefault')}
                  </li>
                ))}
              </ul>
            ) : (
              <p>{translate('noInputDeclared')}</p>
            )}
            <h4>{translate('dependenciesDeclared')}</h4>
            <p>
              {translate('dependencyExecutor')}{' '}
              {item.dependency_executor || translate('notDeclared')}
              {translate('commandsAndDefaultsAreOmitted')}
            </p>
            {item.dependencies.length ? (
              <ul>
                {item.dependencies.map((dep, index) => (
                  <li key={index}>
                    {dep.description} {translate('verification')}{' '}
                    {dep.has_prereq ? translate('declared') : translate('absent')}{' '}
                    {translate('setup')}{' '}
                    {dep.has_setup ? translate('declared2') : translate('absent')}
                  </li>
                ))}
              </ul>
            ) : (
              <p>{translate('noKnownAddiction')}</p>
            )}
            <h4>{translate('metadataReview')}</h4>
            <p>{reviewLabels[item.review_status]}</p>
            {history.isLoading ? (
              <Loading />
            ) : history.error ? (
              <Failure error={history.error} />
            ) : (
              <>
                <p>
                  {translate('last')} {history.data!.items.length} {translate('of')}{' '}
                  {history.data!.total} {translate('revisionsPreviousDecisionsArePreserved')}
                </p>
                <ul>
                  {history.data!.items.map((row) => (
                    <li key={row.id}>
                      #{row.sequence} · {reviewLabels[row.decision]} · {date(row.created_at)} ·{' '}
                      {row.reviewed_by}: {row.note}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {user.role === 'administrator' && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault()
                  setBusy(true)
                  setError(null)
                  try {
                    await api(`/catalog/atomic/entries/${id}/reviews`, {
                      method: 'POST',
                      body: JSON.stringify({
                        decision,
                        note,
                        expected_sequence: item.review_sequence,
                      }),
                    })
                    setNote('')
                    await cache.invalidateQueries()
                  } catch (err) {
                    setError(err instanceof Error ? err : new Error(translate('reviewFailed')))
                    await cache.invalidateQueries()
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                <label>
                  {translate('decisionOnTheMetadata')}
                  <select
                    aria-label={translate('decisionOnTheMetadata')}
                    value={decision}
                    onChange={(e) => setDecision(e.target.value)}
                  >
                    <option value="reviewed">{translate('reviewedMetadata')}</option>
                    <option value="rejected">{translate('metadataRejected')}</option>
                  </select>
                </label>
                <label>
                  {translate('justificationOfTheReview')}
                  <textarea
                    aria-label={translate('justificationOfTheReview')}
                    required
                    maxLength={2000}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </label>
                {error && <Failure error={error} />}
                <button className="button primary" disabled={busy || !note.trim()} type="submit">
                  {translate('registerMetadataReview')}
                </button>
              </form>
            )}
          </>
        )
      )}
    </Modal>
  )
}
