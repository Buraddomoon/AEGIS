import { translate } from './i18n'
import { useState } from 'react'
import { api, Failure, Loading, Modal, Submit, useAction, useData } from './lib'
import type { Page } from './types'

interface Connection {
  id: string
  revision: number
  owner: string
  isolation: string
  laboratory_id: string
  asset_id: string
  platform: string
  test_id: string
  review_hash: string
}

export function LinuxRegistration({ onClose }: { onClose: () => void }) {
  const connections = useData<Page<Connection> & { mode: 'legacy' | 'registry' }>(
      '/labs/linux/connections?limit=100',
    ),
    [connectionId, setConnectionId] = useState(''),
    [name, setName] = useState(translate('linuxLab')),
    [owner, setOwner] = useState(''),
    [review, setReview] = useState(''),
    [confirmed, setConfirmed] = useState<string | null>(null),
    { busy, run } = useAction()
  const entry = connections.data?.items?.find((item) => item.id === connectionId)
  const registry = connections.data?.mode === 'registry'
  return (
    <Modal title={translate('registrationLinuxLabRevised')} onClose={onClose}>
      <div className="notice">{translate('onlyTheRunnerFixedInTheDeploymentWill')}</div>
      {connections.isLoading && <Loading />}
      {connections.error && <Failure error={connections.error} />}
      {registry && (
        <label>
          {translate('connectionApproved')}
          <select
            required
            value={connectionId}
            onChange={(event) => {
              setConnectionId(event.target.value)
              setConfirmed(null)
            }}
          >
            <option value="">{translate('selectARevision')}</option>
            {connections.data?.items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.id} {translate('review2')} {item.revision}
              </option>
            ))}
          </select>
        </label>
      )}
      {entry && (
        <div className="notice registry-review">
          <p>
            {translate('linux')} {entry.test_id}
          </p>
          <p>
            {translate('laboratory')} {entry.laboratory_id} {translate('active4')} {entry.asset_id}
          </p>
          <p>
            {entry.owner} · {entry.isolation}
          </p>
        </div>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!connections.data || connections.error || (registry && !entry)) return
          void run(async () => {
            await api('/labs/linux/register', {
              method: 'POST',
              body: JSON.stringify({
                name,
                owner: entry?.owner ?? owner,
                ...(entry
                  ? { registry_id: entry.id, confirm_registry_hash: entry.review_hash }
                  : {}),
                isolation_review: review,
                confirm_isolation_review: confirmed === (entry?.review_hash ?? 'legacy'),
              }),
            })
            onClose()
          }, translate('bindingLinuxRegisteredStillNoExecutionAuthorization'))
        }}
      >
        <label>
          {translate('name')}
          <input
            required
            minLength={3}
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          {translate('responsible')}
          <input
            required
            minLength={3}
            maxLength={120}
            value={entry?.owner ?? owner}
            readOnly={registry}
            onChange={(e) => setOwner(e.target.value)}
          />
        </label>
        <label>
          {translate('isolationReview')}
          <textarea
            required
            minLength={20}
            maxLength={4000}
            value={review}
            onChange={(e) => setReview(e.target.value)}
            placeholder={translate('describeIdentityIsolatedNetworkTmpfsPrivilegesAndRevised')}
          />
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            required
            checked={confirmed === (entry?.review_hash ?? 'legacy')}
            onChange={(e) =>
              setConfirmed(e.target.checked ? (entry?.review_hash ?? 'legacy') : null)
            }
          />
          <span>{translate('iReviewedAndAuthorizedTheRegistrationOfThis')}</span>
        </label>
        <div className="form-actions">
          <button type="button" className="button" onClick={onClose}>
            {translate('cancel')}
          </button>
          <Submit
            busy={busy || connections.isLoading}
            disabled={!!connections.error || (registry && !entry)}
          >
            {translate('registerBinding')}
          </Submit>
        </div>
      </form>
    </Modal>
  )
}
