import { translate } from './i18n'
import { useState } from 'react'
import { Empty, Failure, Loading, Modal, useData } from './lib'
import { MappingPreview } from './MappingPreview'
import type {
  ConversionProfile,
  ConversionProfiles,
  ConversionReadiness,
  Page,
  Rule,
  RuleVersion,
} from './types'

export function RuleReadiness({ rule, onClose }: { rule: Rule; onClose: () => void }) {
  const versions = useData<Page<RuleVersion>>(`/rules/${rule.id}/versions`)
  const profiles = useData<ConversionProfiles>('/sigma/conversion-profiles')
  const [versionId, setVersionId] = useState(''),
    [profileId, setProfileId] = useState('')
  const saved = versions.data?.items.find((v) => v.id === versionId) ?? versions.data?.items[0]
  const profile = profiles.data?.items.find((p) => p.id === profileId) ?? profiles.data?.items[0]
  const error = versions.error ?? profiles.error
  return (
    <Modal title={translate('preparationSigma', rule.title)} onClose={onClose}>
      <p className="notice">{translate('offlineDiagnosisOfTheCandidateProfileToGenerate')}</p>
      {versions.isLoading || profiles.isLoading ? (
        <Loading />
      ) : error ? (
        <Failure error={error} />
      ) : !saved || !profile ? (
        <Empty title={translate('preparationNotAvailable')}>
          {translate('aSavedVersionAndARevisedProfileAre')}
        </Empty>
      ) : (
        <>
          <label>
            {translate('preparationVersion')}
            <select value={saved.id} onChange={(e) => setVersionId(e.target.value)}>
              {versions.data!.items.map((v) => (
                <option key={v.id} value={v.id}>
                  v{v.version} · {v.id}
                </option>
              ))}
            </select>
          </label>
          <label>
            {translate('candidateProfile')}
            <select value={profile.id} onChange={(e) => setProfileId(e.target.value)}>
              {profiles.data!.items.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.id}
                </option>
              ))}
            </select>
          </label>
          <ReadinessResult
            key={`${saved.id}:${profile.sha256}`}
            ruleId={rule.id}
            saved={saved}
            profile={profile}
          />
        </>
      )}
    </Modal>
  )
}

function ReadinessResult({
  ruleId,
  saved,
  profile,
}: {
  ruleId: string
  saved: RuleVersion
  profile: ConversionProfile
}) {
  const result = useData<ConversionReadiness>(
    `/rules/${ruleId}/versions/${saved.id}/conversion-readiness?profile_id=${encodeURIComponent(profile.id)}`,
  )
  if (result.isLoading) return <Loading />
  if (result.error) return <Failure error={result.error} />
  const data = result.data
  if (!data) return null
  if (
    data.rule_id !== ruleId ||
    data.rule_version_id !== saved.id ||
    data.rule_version !== saved.version ||
    data.sha256 !== saved.sha256 ||
    data.profile.id !== profile.id ||
    data.profile.sha256 !== profile.sha256
  )
    return (
      <Failure
        error={
          new Error('O diagnóstico recebido não corresponde à versão e ao perfil selecionados.')
        }
      />
    )
  return (
    <>
      <p className="mono muted-text">
        v{data.rule_version} · {data.rule_version_id}
        <br />
        {translate('sha2')} {data.sha256}
        <br />
        {data.readiness_version} {translate('pysigma')} {data.pysigma_version}
      </p>
      <h3>{translate('nonExecutableCandidateProfile')}</h3>
      <ul className="readiness-blockers">
        {data.blockers.map((b, i) => (
          <li key={i}>
            {b.message}
            <small className="mono muted-text">{b.code}</small>
          </li>
        ))}
      </ul>
      <h3>{translate('fieldsCandidateMapping')}</h3>
      <p>
        {translate('logsourceMatches')}{' '}
        {data.logsource_matches ? translate('yes') : translate('no')}{' '}
        {translate('declaredFieldsMapped')}{' '}
        {data.field_mapping_complete ? translate('yes') : translate('no')}.
      </p>
      <p className="muted-text">{translate('mappedNamesDoNotProveEquivalenceOfThe')}</p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>{translate('fieldSigmaDeclared')}</th>
              <th>{translate('candidatePath')}</th>
            </tr>
          </thead>
          <tbody>
            {data.mappings.map((row) => (
              <tr key={row.source_field}>
                <td className="mono">{row.source_field}</td>
                <td className="mono">{row.target_field ?? translate('noMapping')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.keyword_selections.length > 0 && (
        <p>
          {translate('targetlessKeywords')} {data.keyword_selections.join(', ')}
        </p>
      )}
      {data.field_references.length > 0 && (
        <p>
          {translate('treatmentFreeFediedrefReferences')} {data.field_references.join(', ')}
        </p>
      )}
      <MappingPreview ruleId={ruleId} saved={saved} profile={profile} />
      <details>
        <summary>{translate('metadataAndProvenance')}</summary>
        <p>
          {translate('packageSnapshotRevisedOn')} {data.backend.snapshot_reviewed_at}
          {translate('thisDiagnosisUsesInstalledVersionsDoesNotConsult')}
        </p>
        <p className="mono muted-text">
          {translate('snapshotSha')} {data.backend.snapshot_sha256}
          <br />
          {translate('profile')} {data.profile.id} · {data.profile.sha256}
        </p>
        {data.backend.packages.map((pkg) => (
          <div key={pkg.name}>
            <h4>
              {pkg.name} {translate('revised')} {pkg.version}
            </h4>
            <p>
              {translate('installed2')} {pkg.installed ?? 'Ausente'} {translate('packageLicense')}{' '}
              {pkg.license}.
            </p>
            <ul>
              {pkg.requirements.map((r, i) => (
                <li key={i}>
                  {r.name} {r.required}
                  {translate('installed')} {r.installed ?? translate('absentDisplay')} ·{' '}
                  {r.satisfied
                    ? translate('requisitionServed')
                    : translate('requisitionNotAnswered')}
                </li>
              ))}
            </ul>
            <a className="text-link" href={pkg.source} target="_blank" rel="noreferrer">
              {translate('officialMetadataOfTheRevisedVersion')}
            </a>
          </div>
        ))}
      </details>
      <h3>{translate('preparationLimits')}</h3>
      <ul>
        {data.limitations.map((limit) => (
          <li key={limit}>{limit}</li>
        ))}
      </ul>
    </>
  )
}
