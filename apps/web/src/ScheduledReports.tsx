import { countMessage, translate } from './i18n'
import { useState } from 'react'
import {
  Badge,
  date,
  downloadFile,
  Empty,
  Failure,
  Go,
  Loading,
  Panel,
  useAction,
  useData,
} from './lib'
import type { Page, ScheduledReport } from './types'

const errors: Record<string, string> = {
  get CONTEXT_MISMATCH() {
    return translate('unconfirmedSourceContextPleaseReferToExecutionAnd')
  },
  get SOURCE_LIMIT() {
    return translate('documentExceededStorageLimitExportExecutionsIndividually')
  },
  get GENERATION_FAILED() {
    return translate('failedToGenerateDocumentAutomaticAttemptsAreLimited')
  },
  get RECOVERY_RECONCILED() {
    return translate('requestRestoredTerminatedDuringRecoveryHistoryPreserved')
  },
}

export function ScheduledReports({
  scheduleId,
  synthetic = true,
}: {
  scheduleId: string
  synthetic?: boolean
}) {
  const [offset, setOffset] = useState(0)
  const query = useData<Page<ScheduledReport> & { schedule_id: string }>(
    `/schedules/${scheduleId}/reports?limit=25&offset=${offset}`,
    3000,
  )
  const { busy, run } = useAction()
  const data = query.data
  const mismatch =
    data &&
    (data.schedule_id !== scheduleId ||
      data.items.some((item) => item.schedule_id !== scheduleId || item.synthetic !== synthetic))
  return (
    <Panel
      title={translate('automaticReports')}
      subtitle={translate(
        'perAuthorizationReadyDocumentConfirmsGenerationDoesNot',
        synthetic ? translate('syntheticSnapshots') : translate('linuxSnapshots'),
      )}
    >
      <p className="muted-text scheduled-report-intro">
        {translate('theFirstExecutionOfEachAuthorizationProducesAn')}
      </p>
      {query.isLoading ? (
        <Loading />
      ) : query.error ? (
        <Failure error={query.error} />
      ) : mismatch ? (
        <Failure
          error={new Error('A lista recebida não corresponde ao agendamento selecionado.')}
        />
      ) : data?.items.length ? (
        <>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{translate('document')}</th>
                  <th>{translate('statusOfGeneration')}</th>
                  <th>{translate('executionsOfOrigin')}</th>
                  <th>{translate('exportSnapshot')}</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => (
                  <tr key={item.id} data-auto-report-id={item.id}>
                    <td>
                      {item.kind === 'BASELINE'
                        ? translate('initialReport')
                        : translate('automaticComparison')}
                      <small>{date(item.generated_at)}</small>
                      <small>
                        {translate('authorisation')} {item.authorization_id.slice(0, 8)}
                      </small>
                    </td>
                    <td>
                      <Badge value={item.state} />
                      <small>
                        {translate('attempts')} {item.attempts}/3
                      </small>
                      {item.error_code && (
                        <p role={item.state === 'FAILED' ? 'alert' : undefined}>
                          {errors[item.error_code] ?? translate('generationFailure')}
                        </p>
                      )}
                      {item.state === 'PENDING' && (
                        <small>
                          {item.attempts
                            ? translate('newAttemptFrom', date(item.next_attempt_at))
                            : translate('waitsForExecutionAndProcessingByTheWorker')}
                        </small>
                      )}
                    </td>
                    <td>
                      <div className="scheduled-report-links">
                        <Go to={`executions/${item.run_id}`}>{translate('currentExecution')}</Go>
                        {item.previous_run_id && (
                          <Go to={`executions/${item.previous_run_id}`}>
                            {translate('previousExecution')}
                          </Go>
                        )}
                      </div>
                    </td>
                    <td>
                      {item.state === 'READY' &&
                      item.document_sha256 &&
                      /^[a-f0-9]{64}$/.test(item.document_sha256) ? (
                        <>
                          <div className="toolbar">
                            {(['json', 'html', 'pdf'] as const).map((format) => (
                              <button
                                key={format}
                                className="button"
                                disabled={busy}
                                aria-label={translate(
                                  'downloadFromAutomaticReport',
                                  format.toUpperCase(),
                                  item.id.slice(0, 8),
                                )}
                                onClick={() =>
                                  void run(
                                    () =>
                                      downloadFile(
                                        `/schedules/${scheduleId}/reports/${item.id}?format=${format}&expected_sha256=${item.document_sha256}`,
                                        `aegis-auto-${item.document_sha256?.slice(0, 16)}.${format}`,
                                      ),
                                    translate('automaticSnapshotExported'),
                                  )
                                }
                              >
                                {format.toUpperCase()}
                              </button>
                            ))}
                          </div>
                          <details>
                            <summary>{translate('documentHash')}</summary>
                            <code className="scheduled-report-hash">{item.document_sha256}</code>
                          </details>
                        </>
                      ) : (
                        translate('noFileAvailable')
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pagination">
            <button
              className="button"
              disabled={!offset}
              onClick={() => setOffset(Math.max(0, offset - 25))}
            >
              {translate('previous')}
            </button>
            <span>{countMessage('documents', data.total)}</span>
            <button
              className="button"
              disabled={offset + 25 >= data.total}
              onClick={() => setOffset(offset + 25)}
            >
              {translate('next')}
            </button>
          </div>
        </>
      ) : (
        <Empty title={translate('noAutomaticReportRequested')}>
          {translate('onlyOccurrencesIssuedAfterTheUpdateRequestDocuments')}
        </Empty>
      )}
    </Panel>
  )
}
