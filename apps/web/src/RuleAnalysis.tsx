import { countMessage, translate } from './i18n'
import { useState } from 'react'
import { Failure, Loading, Modal, useData } from './lib'
import type { Page, Rule, RuleVersion, SigmaAnalysis } from './types'

const checks: Record<string, string> = {
  get condition_resolution() {
    return translate('resolutionOfConditions')
  },
  get unused_selection() {
    return translate('selectionsNotReferenced')
  },
  get all_without_contains() {
    return translate('useOfAllWithoutContainers')
  },
  get consecutive_wildcards() {
    return translate('resecutiveJokers')
  },
  get control_character() {
    return translate('controlCharacters')
  },
}
const severities: Record<string, string> = {
  get HIGH() {
    return translate('high')
  },
  get MEDIUM() {
    return translate('medium')
  },
  get LOW() {
    return translate('low')
  },
}

export function RuleAnalysis({ rule, onClose }: { rule: Rule; onClose: () => void }) {
  const versions = useData<Page<RuleVersion>>(`/rules/${rule.id}/versions`)
  const [selected, setSelected] = useState('')
  const saved = versions.data?.items.find((v) => v.id === selected) ?? versions.data?.items[0]
  return (
    <Modal title={translate('staticAnalysis', rule.title)} onClose={onClose}>
      <p className="notice">{translate('partialVerificationsOfTheSavedContentTheyDo')}</p>
      {versions.isLoading ? (
        <Loading />
      ) : versions.error ? (
        <Failure error={versions.error} />
      ) : saved ? (
        <>
          <label>
            {translate('analyticalVersion')}
            <select value={saved.id} onChange={(e) => setSelected(e.target.value)}>
              {versions.data!.items.map((v) => (
                <option key={v.id} value={v.id}>
                  v{v.version} · {v.id}
                </option>
              ))}
            </select>
          </label>
          <AnalysisResult key={saved.id} ruleId={rule.id} saved={saved} />
        </>
      ) : (
        <p>{translate('noVersionAvailableForAnalysis')}</p>
      )}
    </Modal>
  )
}

function AnalysisResult({ ruleId, saved }: { ruleId: string; saved: RuleVersion }) {
  const result = useData<SigmaAnalysis>(`/rules/${ruleId}/versions/${saved.id}/analysis`)
  if (result.isLoading) return <Loading />
  if (result.error) return <Failure error={result.error} />
  const data = result.data
  if (!data) return null
  if (
    data.rule_id !== ruleId ||
    data.rule_version_id !== saved.id ||
    data.rule_version !== saved.version ||
    data.sha256 !== saved.sha256
  )
    return <Failure error={new Error('A análise recebida não corresponde à versão selecionada.')} />
  return (
    <>
      <p className="mono muted-text">
        v{data.rule_version} · {data.rule_version_id}
        <br />
        {translate('sha2')} {data.sha256}
        <br />
        {data.analyzer_version} {translate('pysigma')} {data.pysigma_version}
      </p>
      <h3>
        {data.findings.length
          ? countMessage('findings', data.findings.length)
          : translate('noFindingsInTheChecksPerformed')}
      </h3>
      <p className="muted-text">{translate('priorityOfRevisionOfTheRuleItDoes')}</p>
      {data.findings.length > 0 && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>{translate('priority')}</th>
                <th>{translate('found')}</th>
                <th>{translate('background')}</th>
              </tr>
            </thead>
            <tbody>
              {data.findings.map((finding, i) => (
                <tr key={i}>
                  <td>{severities[finding.severity] ?? finding.severity}</td>
                  <td>
                    {finding.message}
                    <small className="mono muted-text">
                      {finding.code} · {finding.origin}
                    </small>
                  </td>
                  <td>
                    {finding.selection && (
                      <div>
                        {translate('selection')} {finding.selection}
                      </div>
                    )}
                    {finding.field && (
                      <div>
                        {translate('field2')} {finding.field}
                      </div>
                    )}
                    {finding.condition_index !== undefined && (
                      <div>
                        {translate('condition')} {finding.condition_index + 1}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h3>{translate('factsOfContent')}</h3>
      <p>
        {translate('declaredFields')}{' '}
        {data.facts.declared_fields.join(', ') || translate('noLinkedFields')}
      </p>
      <p>
        {translate('selections')} {data.facts.selections.join(', ')}
      </p>
      {data.facts.keyword_selections.length > 0 && (
        <p>
          {translate('keywordSelections')} {data.facts.keyword_selections.join(', ')}
        </p>
      )}
      <pre>{JSON.stringify(data.facts.logsource, null, 2)}</pre>
      <pre>{data.facts.conditions.join('\n')}</pre>
      <h3>{translate('checksCarriedOut')}</h3>
      <ul>
        {data.checks.map((check) => (
          <li key={check}>{checks[check] ?? check}</li>
        ))}
      </ul>
      {data.skipped_checks.length > 0 && (
        <p>
          {translate('notExecutedByUnresolvedCondition')}{' '}
          {data.skipped_checks.map((check) => checks[check] ?? check).join(', ')}.
        </p>
      )}
      <h3>{translate('conversionAndDeployment')}</h3>
      <p>{translate('backendAndPipelineNotConfiguredNoConversionOr')}</p>
      <ul>
        {data.limitations.map((limit) => (
          <li key={limit}>{limit}</li>
        ))}
      </ul>
    </>
  )
}
