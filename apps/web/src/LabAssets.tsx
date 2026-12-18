import { countMessage, translate } from './i18n'
import { useState } from 'react'
import { Badge, date, Empty, Failure, Loading, Modal, useData } from './lib'
import type { Asset, Page } from './types'

export function LabAssets({ laboratoryId }: { laboratoryId: string }) {
  const data = useData<Page<Asset>>(`/assets?laboratory_id=${encodeURIComponent(laboratoryId)}`),
    [selected, setSelected] = useState<Asset | null>(null)
  if (data.isLoading) return <Loading />
  if (data.error) return <Failure error={data.error} />
  return (
    <>
      <h3>{translate('assetsAndCapacity')}</h3>
      {!data.data?.items.length && <Empty title={translate('noRegisteredAssets')} />}
      {data.data?.items
        .filter((asset) => asset.laboratory_id === laboratoryId)
        .map((asset) => (
          <div key={asset.id} className="notice lab-asset">
            <p>
              <strong>{asset.name}</strong> · {asset.platform} ·{' '}
              <Badge value={asset.connection_status} />
            </p>
            <p>
              {asset.authorized ? translate('authorized') : translate('repealed2')} ·{' '}
              {asset.synthetic ? translate('synthetic3') : translate('real2')}
            </p>
            <p className="mono muted-text">
              {translate('active2')} {asset.id} {translate('externalIdentity')} {asset.external_id}
            </p>
            <p>
              {asset.available_test_ids.length
                ? translate('reviewedProfiles', asset.available_test_ids.join(', '))
                : translate('noRevisedExecutionCapability')}
            </p>
            <button className="text-link" onClick={() => setSelected(asset)}>
              {translate('assetHistory')} {asset.name}
            </button>
          </div>
        ))}
      {selected && (
        <AssetHistory key={selected.id} asset={selected} onClose={() => setSelected(null)} />
      )}
    </>
  )
}

function AssetHistory({ asset, onClose }: { asset: Asset; onClose: () => void }) {
  const [page, setPage] = useState(0),
    history = useData<
      Page<{ id: string; run_id: string; state: string; created_at: string; synthetic: boolean }>
    >(`/assets/${encodeURIComponent(asset.id)}/history?offset=${page * 25}&limit=25`)
  return (
    <Modal title={translate('history2', asset.name)} onClose={onClose}>
      {history.isLoading ? (
        <Loading />
      ) : history.error ? (
        <Failure error={history.error} />
      ) : (
        <>
          {!history.data?.items.length && <Empty title={translate('noRegisteredExecutions')} />}
          {history.data?.items.map((item) => (
            <p key={item.id}>
              <a className="text-link" href={`#executions/${item.run_id}`}>
                {date(item.created_at)} · {item.state} ·{' '}
                {item.synthetic ? translate('synthetic5') : 'real'}
              </a>
            </p>
          ))}
          <div className="pagination">
            <button className="button" disabled={!page} onClick={() => setPage(page - 1)}>
              {translate('previous')}
            </button>
            <span>{countMessage('records', history.data?.total ?? 0)}</span>
            <button
              className="button"
              disabled={(page + 1) * 25 >= (history.data?.total ?? 0)}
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
