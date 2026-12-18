import { translate } from './i18n'
import { useState } from 'react'
import { Failure, Loading, useData } from './lib'
import type { ConversionProfile, RuleVersion, SigmaMappingPreview } from './types'

type Props = { ruleId: string; saved: RuleVersion; profile: ConversionProfile }

export function MappingPreview(props: Props) {
  const [visible, setVisible] = useState(false)
  return (
    <section>
      <h3>{translate('fieldTransformationPreview')}</h3>
      <p className="muted-text">{translate('applyARevisedMemoryRenameItDoesNot')}</p>
      <button className="button secondary" onClick={() => setVisible(!visible)}>
        {visible ? translate('hideFieldsPreview') : translate('generateFieldsPreview')}
      </button>
      {visible && (
        <PreviewResult
          key={`${props.ruleId}:${props.saved.id}:${props.saved.sha256}:${props.profile.sha256}`}
          {...props}
        />
      )}
    </section>
  )
}

function PreviewResult({ ruleId, saved, profile }: Props) {
  const result = useData<SigmaMappingPreview>(
    `/rules/${ruleId}/versions/${saved.id}/mapping-preview?profile_id=${encodeURIComponent(profile.id)}`,
  )
  if (result.isLoading) return <Loading />
  if (result.error) return <Failure error={result.error} />
  const data = result.data
  if (!data) return null
  const digests = [data.pipeline?.sha256, data.document_sha256]
  if (
    data.rule_id !== ruleId ||
    data.rule_version_id !== saved.id ||
    data.rule_version !== saved.version ||
    data.sha256 !== saved.sha256 ||
    data.profile?.id !== profile.id ||
    data.profile?.sha256 !== profile.sha256 ||
    data.preview_version !== 'sigma-mapping-preview/1' ||
    data.pipeline?.version !== data.preview_version ||
    data.pipeline?.profile_id !== profile.id ||
    data.pipeline?.profile_sha256 !== profile.sha256 ||
    digests.some((hash) => !hash || !/^[a-f0-9]{64}$/.test(hash)) ||
    data.can_convert !== false ||
    data.query_generated !== false ||
    data.siem_queried !== false ||
    data.deployment_performed !== false ||
    data.index_mapping_verified !== false ||
    !['previewed', 'unsupported'].includes(data.status) ||
    (data.status === 'previewed' && (!data.before_detection || !data.after_detection)) ||
    (data.status === 'unsupported' && (data.before_detection || data.after_detection))
  )
    return (
      <Failure
        error={
          new Error(
            'A prévia recebida não corresponde à versão, ao perfil ou ao contrato revisado.',
          )
        }
      />
    )
  return (
    <div>
      <h4>
        {data.status === 'previewed'
          ? translate('previaOfGeneratedFields')
          : translate('ruleOutsideThePreSetSubset')}
      </h4>
      {data.blockers.length > 0 && (
        <ul>
          {data.blockers.map((blocker) => (
            <li key={blocker.code}>{blocker.message}</li>
          ))}
        </ul>
      )}
      {data.status === 'previewed' && (
        <>
          <p className="notice">{translate('onlyTransformedFieldsTheQueryUsesASeparate')}</p>
          <h4>{translate('beforeNormalizedDetection')}</h4>
          <pre>{JSON.stringify(data.before_detection, null, 2)}</pre>
          <h4>{translate('thenNormalizedDetection')}</h4>
          <pre>{JSON.stringify(data.after_detection, null, 2)}</pre>
        </>
      )}
      <details>
        <summary>{translate('integrityAndLimitsOfPrior')}</summary>
        <p className="mono muted-text">
          {data.preview_version} {translate('pysigma')} {data.pipeline.pysigma_version}
          <br />
          {translate('pipelineSha')} {data.pipeline.sha256}
          <br />
          {translate('documentSha')} {data.document_sha256}
        </p>
        <ul>
          {data.limitations.map((limit) => (
            <li key={limit}>{limit}</li>
          ))}
        </ul>
      </details>
    </div>
  )
}
