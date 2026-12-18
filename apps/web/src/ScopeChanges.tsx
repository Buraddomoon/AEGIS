import { countMessage, translate } from './i18n'
import type { Comparison, ScopeChange } from './types'

export function ScopeChanges({ changes }: { changes: Comparison['scope_changes'] }) {
  const groups: [string, ScopeChange[] | null][] = [
    [translate('inventoryVersionsSigma'), changes.rule_versions],
    [translate('associationsBetweenRulesAndTests'), changes.rule_test_links],
    [translate('testDefinitions'), changes.test_definitions],
    [translate('environmentAndCollection'), changes.environment],
  ]
  return (
    <section className="scope-differences">
      <h3>{translate('changesInTheRegisteredScope')}</h3>
      <p className="muted-text">
        {translate('configurationDifferencesAreTheContextOfTheEvaluation')}
      </p>
      {!changes.link_context_recorded && (
        <div className="notice warning">
          {translate('thePreviousHistoryDidNotRecordAssociationsBetween')}
        </div>
      )}
      {changes.catalog_context_recorded === false && (
        <div className="notice warning">{translate('oneOfTheExecutionsDidNotRecordThe')}</div>
      )}
      {groups.map(
        ([label, rows]) =>
          rows && (
            <div key={label}>
              {rows.length ? (
                <details className="scope-details">
                  <summary>
                    {label} · {countMessage('changes', rows.length)}
                  </summary>
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>{translate('fieldOrIdentifier')}</th>
                          <th>{translate('previous')}</th>
                          <th>{translate('current')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row) => (
                          <tr key={row.key}>
                            <td>
                              <code>{row.key}</code>
                            </td>
                            <td>
                              <pre>{JSON.stringify(row.before, null, 2)}</pre>
                            </td>
                            <td>
                              <pre>{JSON.stringify(row.after, null, 2)}</pre>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              ) : (
                <p className="muted-text">
                  {label} {translate('noChangesRecorded')}
                </p>
              )}
            </div>
          ),
      )}
    </section>
  )
}
