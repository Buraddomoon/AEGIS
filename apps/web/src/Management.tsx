import {
  browserTimeZone,
  displayTimeZonePreference,
  labels,
  messages,
  number,
  saveDisplayTimeZone,
  timeZones,
} from './i18n'
import { useId, useState } from 'react'
import { AccountSettings, UserMaintenance } from './AccountSettings'
import { LabAssets } from './LabAssets'
import { LinuxRegistration } from './LinuxRegistration'
import { BindingReview } from './BindingReview'
import { LinuxTrust } from './LinuxTrust'
import { WazuhBinding } from './WazuhBinding'
import { RuleTestLinks } from './RuleTestLinks'
import { RuleAnalysis } from './RuleAnalysis'
import { RuleReadiness } from './RuleReadiness'
import { RuleConversion } from './RuleConversion'
import {
  CheckCircle2,
  FileCode2,
  FlaskConical,
  History,
  LockKeyhole,
  Plus,
  Radio,
  Upload,
  Users,
} from 'lucide-react'
import {
  api,
  Badge,
  date,
  Empty,
  Failure,
  Loading,
  Modal,
  PageHeading,
  Panel,
  TableScroll,
  Submit,
  useAction,
  useData,
} from './lib'
import { LEGACY_WORKSPACE, WorkspaceMembers, type Workspace } from './Workspaces'
import type { Audit, Connectors, Lab, Page, Rule, RuleVersion, User } from './types'

const management = messages.management

export function Laboratories({
  user,
  hostProfiles = true,
}: {
  user: User
  hostProfiles?: boolean
}) {
  const data = useData<Page<Lab & { active_run_state: string | null }>>('/labs', 3000),
    { busy, run } = useAction(),
    [registering, setRegistering] = useState(false),
    [bindingLab, setBindingLab] = useState<Lab | null>(null),
    [telemetryLab, setTelemetryLab] = useState<Lab | null>(null),
    [selected, setSelected] = useState<string | null>(null)
  return (
    <>
      <PageHeading
        eyebrow={management.labsEyebrow}
        title={management.labsTitle}
        action={
          hostProfiles &&
          user.role === 'administrator' && (
            <button className="button primary" onClick={() => setRegistering(true)}>
              <Plus size={17} />
              {management.registerLinux}
            </button>
          )
        }
        description={management.labsDescription}
      />
      {data.isLoading ? (
        <Loading />
      ) : data.error ? (
        <Failure error={data.error} />
      ) : (
        data.data?.items.map((l) => (
          <Panel className="lab-panel" key={l.id}>
            <div className="lab-title">
              <span className="test-icon">
                <FlaskConical size={25} />
              </span>
              <div>
                <h2>{l.name}</h2>
                <p>{l.description}</p>
              </div>
              <Badge value={l.connection_status} />
            </div>
            <div className="lab-details">
              <div>
                <small>{management.authorization}</small>
                <strong>{l.authorized ? management.authorized : management.revoked}</strong>
              </div>
              <div>
                <small>{management.owner}</small>
                <strong>{l.owner}</strong>
              </div>
              <div>
                <small>{management.environmentVersion}</small>
                <strong>v{l.environment_version}</strong>
              </div>
              <div>
                <small>{management.capability}</small>
                <strong>
                  {l.synthetic
                    ? management.syntheticAdapters
                    : l.execution_capability === 'linux-marker-only'
                      ? management.reviewedLinuxProfile
                      : l.execution_capability === 'windows-marker-only'
                        ? management.windowsSingleUse
                        : management.disconnected}
                </strong>
              </div>
            </div>
            <div className="notice">
              <LockKeyhole size={18} />
              {l.isolation}
            </div>
            <p className="mono muted-text">
              {messages.common.id} {l.id}
            </p>
            <LabAssets laboratoryId={l.id} />
            {l.kind === 'linux' && <LinuxTrust lab={l} />}
            {l.kind === 'linux' && (
              <button className="button" onClick={() => setTelemetryLab(l)}>
                {management.reviewWazuh}
              </button>
            )}
            {(l.kind === 'linux' || l.execution_capability === 'windows-marker-only') && (
              <button className="text-link" onClick={() => setSelected(l.id)}>
                {management.verificationHistory}
              </button>
            )}
            {l.active_run_id && (
              <p>
                {management.reservedLab}{' '}
                <a href={`#executions/${l.active_run_id}`} className="text-link">
                  {l.active_run_id.slice(0, 8)} · {l.active_run_state}
                </a>
              </p>
            )}
            {user.role === 'administrator' &&
              (l.kind === 'demo' ||
                l.kind === 'linux' ||
                l.execution_capability === 'windows-marker-only') && (
                <div className="inline-actions">
                  {l.kind === 'linux' && (
                    <button className="button" onClick={() => setBindingLab(l)}>
                      {management.reviewBinding}
                    </button>
                  )}
                  {(l.kind === 'linux' || l.execution_capability === 'windows-marker-only') && (
                    <button
                      className="button"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          () =>
                            api(`/labs/${l.id}/preflight`, {
                              method: 'POST',
                              body: JSON.stringify({ confirm: true }),
                            }),
                          management.preflightRecorded,
                        )
                      }
                    >
                      {management.verifyMtls}
                    </button>
                  )}
                  <button
                    className="button"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () =>
                          api(`/labs/${l.id}/authorization`, {
                            method: 'PATCH',
                            body: JSON.stringify({ authorized: !l.authorized }),
                          }),
                        management.authorizationUpdated,
                      )
                    }
                  >
                    {l.authorized
                      ? management.revokeAuthorization
                      : management.authorizeLab(
                          l.synthetic
                            ? management.demoLab
                            : l.kind === 'windows'
                              ? management.windowsLab
                              : management.linuxLab,
                        )}
                  </button>
                  {l.active_run_state === 'CLEANUP_FAILED' && (
                    <button
                      className="button"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          () =>
                            api(`/labs/${l.id}/recover`, {
                              method: 'POST',
                              body: JSON.stringify({ confirm: true }),
                            }),
                          management.recoveryRecorded,
                        )
                      }
                    >
                      {l.synthetic ? management.confirmReview : management.confirmCleanup}
                    </button>
                  )}
                </div>
              )}
          </Panel>
        ))
      )}
      <div className="notice">
        <Radio size={18} />
        {management.realLabRequirements}
      </div>
      {telemetryLab && (
        <WazuhBinding lab={telemetryLab} user={user} onClose={() => setTelemetryLab(null)} />
      )}
      {registering && <LinuxRegistration onClose={() => setRegistering(false)} />}
      {bindingLab && (
        <BindingReview
          lab={data.data?.items.find((lab) => lab.id === bindingLab.id) ?? bindingLab}
          onClose={() => setBindingLab(null)}
        />
      )}
      {selected && <VerificationHistory id={selected} onClose={() => setSelected(null)} />}
    </>
  )
}

function VerificationHistory({ id, onClose }: { id: string; onClose: () => void }) {
  const data = useData<
    Page<{ id: string; success: boolean; reason: string; expires_at: string; created_at: string }>
  >(`/labs/${id}/verifications`)
  return (
    <Modal title={management.runnerVerifications} onClose={onClose}>
      {data.isLoading ? (
        <Loading />
      ) : data.error ? (
        <Failure error={data.error} />
      ) : data.data?.items.length ? (
        data.data.items.map((v) => (
          <article key={v.id}>
            <strong>
              {v.success ? management.preflightConfirmed : management.preflightFailed}
            </strong>
            <p>{v.reason}</p>
            <p>{management.verificationValidity(date(v.created_at), date(v.expires_at))}</p>
          </article>
        ))
      ) : (
        <Empty title={management.noVerifications} />
      )}
    </Modal>
  )
}

export function Rules({ user }: { user: User }) {
  const data = useData<Page<Rule>>('/rules?limit=1000'),
    [creating, setCreating] = useState(false),
    [selected, setSelected] = useState<Rule | null>(null),
    [linked, setLinked] = useState<Rule | null>(null),
    [analyzed, setAnalyzed] = useState<Rule | null>(null),
    [prepared, setPrepared] = useState<Rule | null>(null),
    [converted, setConverted] = useState<Rule | null>(null)
  return (
    <>
      <PageHeading
        eyebrow={management.rulesEyebrow}
        title={management.rulesTitle}
        description={management.rulesDescription}
        action={
          user.role !== 'viewer' && (
            <button className="button primary" onClick={() => setCreating(true)}>
              <Plus size={17} />
              {management.importRule}
            </button>
          )
        }
      />
      <div className="notice">
        <FileCode2 size={18} />
        {management.parsingLimit}
      </div>
      <Panel>
        {data.isLoading ? (
          <Loading />
        ) : data.error ? (
          <Failure error={data.error} />
        ) : data.data?.items.length ? (
          <TableScroll label={management.rulesTitle}>
            <thead>
              <tr>
                <th scope="col">{management.rule}</th>
                <th scope="col">{management.version}</th>
                <th scope="col">{management.state}</th>
                <th scope="col">{messages.common.actions}</th>
              </tr>
            </thead>
            <tbody>
              {data.data.items.map((r) => (
                <tr key={r.id}>
                  <td className="table-title">
                    {r.title}
                    <small>{r.sigma_id}</small>
                  </td>
                  <td>v{r.latest_version}</td>
                  <td>
                    <span className="subtle-tag">{management.syntaxValid}</span>
                  </td>
                  <td>
                    <div className="rule-actions">
                      <button className="text-link" onClick={() => setSelected(r)}>
                        <History size={16} />
                        {management.versionComparison}
                      </button>
                      <button className="text-link" onClick={() => setAnalyzed(r)}>
                        {management.staticAnalysis}
                      </button>
                      <button className="text-link" onClick={() => setLinked(r)}>
                        {management.testReviews}
                      </button>
                      <button className="text-link" onClick={() => setPrepared(r)}>
                        {management.conversionReadiness}
                      </button>
                      <button className="text-link" onClick={() => setConverted(r)}>
                        {management.generateQuery}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableScroll>
        ) : (
          <Empty title={management.noRules}>{management.importSuggestion}</Empty>
        )}
      </Panel>
      {creating && <SigmaForm onClose={() => setCreating(false)} />}{' '}
      {selected && <RuleHistory rule={selected} onClose={() => setSelected(null)} />}
      {prepared && <RuleReadiness rule={prepared} onClose={() => setPrepared(null)} />}
      {converted && <RuleConversion rule={converted} onClose={() => setConverted(null)} />}
      {analyzed && <RuleAnalysis rule={analyzed} onClose={() => setAnalyzed(null)} />}
      {linked && <RuleTestLinks rule={linked} user={user} onClose={() => setLinked(null)} />}
    </>
  )
}

function SigmaForm({ onClose }: { onClose: () => void }) {
  const helpId = useId()
  const [content, setContent] = useState(''),
    [fileError, setFileError] = useState(''),
    { busy, run } = useAction()
  return (
    <Modal title={management.importYaml} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            await api('/rules', { method: 'POST', body: JSON.stringify({ content }) })
            onClose()
          }, management.syntaxRecorded)
        }}
      >
        <label className="file-label">
          <Upload size={18} />
          {management.chooseFile}
          <input
            type="file"
            accept=".yaml,.yml"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              setFileError('')
              if (!file) return
              if (file.size > 65536) {
                setFileError(management.fileTooLarge)
                return
              }
              setContent(await file.text())
            }}
          />
        </label>
        {fileError && (
          <div className="notice danger" role="alert">
            {fileError}
          </div>
        )}
        <label>
          {management.ruleContent}
          <textarea
            className="code-input"
            aria-describedby={helpId}
            rows={16}
            required
            value={content}
            maxLength={65536}
            onChange={(e) => setContent(e.target.value)}
            placeholder={
              'title: Minha regra\nid: UUID\nstatus: experimental\nlogsource:\n  category: process_creation\n  product: linux\ndetection:\n  selection:\n    Image|endswith: /sh\n  condition: selection'
            }
          />
        </label>
        <p className="muted-text" id={helpId}>
          {management.importLimits}
        </p>
        <div className="form-actions">
          <button className="button" type="button" onClick={onClose}>
            {messages.common.cancel}
          </button>
          <Submit busy={busy}>{management.validateSave}</Submit>
        </div>
      </form>
    </Modal>
  )
}

function RuleHistory({ rule, onClose }: { rule: Rule; onClose: () => void }) {
  const data = useData<Page<RuleVersion>>(`/rules/${rule.id}/versions`),
    [previous, setPrevious] = useState('')
  const newest = data.data?.items[0],
    older = data.data?.items.find((v) => String(v.version) === previous) ?? data.data?.items[1]
  return (
    <Modal title={management.ruleVersions(rule.title)} onClose={onClose}>
      {data.isLoading ? (
        <Loading />
      ) : data.error ? (
        <Failure error={data.error} />
      ) : (
        newest && (
          <>
            <p className="muted-text">
              {management.associations(newest.techniques.join(', ') || management.noAssociations)}
            </p>
            {data.data!.items.length > 1 && (
              <label>
                {management.comparePrevious}
                <select
                  value={previous || String(older?.version)}
                  onChange={(e) => setPrevious(e.target.value)}
                >
                  {data.data!.items.slice(1).map((v) => (
                    <option value={v.version} key={v.id}>
                      {management.versionDate(v.version, date(v.created_at))}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="version-grid">
              {older && (
                <div>
                  <h3>{management.previousVersion(older.version)}</h3>
                  <pre>{older.content}</pre>
                </div>
              )}
              <div>
                <h3>{management.currentVersion(newest.version)}</h3>
                <pre>{newest.content}</pre>
              </div>
            </div>
            <p className="mono muted-text">
              {management.versionDigest(newest.version, newest.sha256)}
            </p>
          </>
        )
      )}
    </Modal>
  )
}

export function Settings({
  user,
  account = user,
  workspace,
}: {
  user: User
  account?: User
  workspace?: Workspace
}) {
  const hostProfiles = !workspace || workspace.id === LEGACY_WORKSPACE
  const [displayTimeZone, setDisplayTimeZone] = useState(displayTimeZonePreference)
  const [preferenceError, setPreferenceError] = useState(false)
  return (
    <>
      <PageHeading
        eyebrow={management.settingsEyebrow}
        title={management.settingsTitle}
        description={management.settingsDescription}
      />
      <Panel title={management.display} subtitle={management.displayDescription}>
        <label>
          {management.dateTimeZone}
          <select
            value={displayTimeZone}
            onChange={(event) => {
              const value = event.target.value
              const saved = saveDisplayTimeZone(value)
              if (saved) setDisplayTimeZone(value)
              setPreferenceError(!saved)
            }}
          >
            <option value="">{management.browserTimeZone(browserTimeZone())}</option>
            {timeZones.map((zone) => (
              <option value={zone} key={zone}>
                {zone}
              </option>
            ))}
          </select>
        </label>
        {preferenceError && <Failure error={new Error(management.timeZoneFailed)} />}
      </Panel>
      <AccountSettings user={account} />
      <IntegrationSettings user={user} hostProfiles={hostProfiles} />
      {account.role === 'administrator' && <UserSettings current={account} />}
      {user.role === 'administrator' ? (
        <>
          {workspace && <WorkspaceMembers workspace={workspace} />}
          <AuditLog />
        </>
      ) : (
        account.role !== 'administrator' && (
          <Panel>
            <Empty title={management.restrictedAdministration}>
              {management.administratorRequired}
            </Empty>
          </Panel>
        )
      )}
    </>
  )
}

function IntegrationSettings({ user, hostProfiles }: { user: User; hostProfiles: boolean }) {
  const data = useData<Connectors>('/connectors', 5000),
    { busy, run } = useAction(),
    [tested, setTested] = useState('')
  return (
    <Panel title={management.integrations} subtitle={management.integrationDescription}>
      {data.isLoading ? (
        <Loading />
      ) : data.error ? (
        <Failure error={data.error} />
      ) : data.data?.items.length ? (
        data.data.items.map((c) => (
          <div className="integration-row" key={c.id}>
            <span className="connector-icon">
              <Radio size={22} />
            </span>
            <div>
              <strong>{c.name}</strong>
              <p>{c.description}</p>
              <Badge value={c.status} />
            </div>
            {c.id === 'wazuh' && data.data?.profiles_enabled && (
              <a className="button" href="#labs">
                {management.consultProfiles}
              </a>
            )}
            {c.id === 'wazuh' &&
              hostProfiles &&
              !data.data?.profiles_enabled &&
              user.role === 'administrator' && (
                <button
                  className="button"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const result = await api<{ status: string }>('/connectors/wazuh/test', {
                        method: 'POST',
                      })
                      setTested(management.connectivityResult(result.status))
                    }, management.connectivityComplete)
                  }
                >
                  <CheckCircle2 size={16} />
                  {management.testConnection}
                </button>
              )}
          </div>
        ))
      ) : (
        <Empty title={management.noIntegrations}>{management.integrationDescription}</Empty>
      )}
      {tested && (
        <div className="notice" role="status">
          {tested}
        </div>
      )}
      <div className="panel-footnote">{management.integrationLimit}</div>
    </Panel>
  )
}

function UserSettings({ current }: { current: User }) {
  const [selected, setSelected] = useState<User | null>(null)
  const data = useData<Page<User>>('/users?limit=1000'),
    [creating, setCreating] = useState(false),
    [username, setUsername] = useState(''),
    [password, setPassword] = useState(''),
    [role, setRole] = useState('viewer'),
    { busy, run } = useAction()
  return (
    <Panel
      title={management.usersTitle}
      subtitle={management.usersDescription}
      action={
        <button className="button" onClick={() => setCreating(true)}>
          <Users size={16} />
          {management.addUser}
        </button>
      }
    >
      {data.isLoading ? (
        <Loading />
      ) : data.error ? (
        <Failure error={data.error} />
      ) : data.data?.items.length ? (
        <TableScroll label={management.usersTitle}>
          <thead>
            <tr>
              <th scope="col">{management.username}</th>
              <th scope="col">{management.role}</th>
              <th scope="col">{management.userStatus}</th>
              <th scope="col">{messages.common.actions}</th>
            </tr>
          </thead>
          <tbody>
            {data.data.items.map((u) => (
              <tr key={u.id}>
                <td>{u.username}</td>
                <td>
                  <Badge value={u.role} />
                </td>
                <td>{u.active ? labels.active : management.disabled}</td>
                <td>
                  <button className="button" onClick={() => setSelected(u)}>
                    {management.manageUser(u.username)}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </TableScroll>
      ) : (
        <Empty title={management.noUsers}>{management.usersDescription}</Empty>
      )}
      {selected && (
        <UserMaintenance target={selected} current={current} onClose={() => setSelected(null)} />
      )}
      {creating && (
        <Modal
          title={management.addUser}
          onClose={() => {
            if (!busy) {
              setPassword('')
              setCreating(false)
            }
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void run(async () => {
                try {
                  await api('/users', {
                    method: 'POST',
                    body: JSON.stringify({ username, password, role }),
                  })
                } finally {
                  setPassword('')
                }
                setUsername('')
                setCreating(false)
              }, management.userCreated)
            }}
          >
            <label>
              {management.username}
              <input
                required
                minLength={3}
                maxLength={80}
                pattern="[a-zA-Z0-9_.@\-]+"
                autoComplete="off"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </label>
            <label>
              {management.initialPassword}
              <input
                type="password"
                required
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <label>
              {management.role}
              <select value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="viewer">{labels.viewer}</option>
                <option value="operator">{labels.operator}</option>
                <option value="administrator">{labels.administrator}</option>
              </select>
            </label>
            <p className="muted-text">{management.roleExplanation}</p>
            <div className="form-actions">
              <Submit busy={busy}>{management.createUser}</Submit>
            </div>
          </form>
        </Modal>
      )}
    </Panel>
  )
}

function AuditLog() {
  const [page, setPage] = useState(0),
    data = useData<Page<Audit>>(`/audit?limit=25&offset=${page * 25}`)
  return (
    <Panel title={management.auditTitle} subtitle={management.auditDescription}>
      {data.isLoading ? (
        <Loading />
      ) : data.error ? (
        <Failure error={data.error} />
      ) : (
        <>
          <TableScroll label={management.auditTitle}>
            <thead>
              <tr>
                <th scope="col">{management.time}</th>
                <th scope="col">{management.action}</th>
                <th scope="col">{management.resource}</th>
                <th scope="col">{management.details}</th>
              </tr>
            </thead>
            <tbody>
              {data.data?.items.map((a) => (
                <tr key={a.id}>
                  <td>{date(a.created_at)}</td>
                  <td>
                    <code>{a.action}</code>
                  </td>
                  <td>
                    <code>{a.resource_id.slice(0, 12)}</code>
                  </td>
                  <td>
                    <details>
                      <summary>{management.inspect}</summary>
                      <pre>{JSON.stringify(a.details, null, 2)}</pre>
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableScroll>
          <div className="pagination">
            <button className="button" disabled={!page} onClick={() => setPage(page - 1)}>
              {messages.common.previous}
            </button>
            <span>{management.auditPage(number(page + 1), number(data.data?.total ?? 0))}</span>
            <button
              className="button"
              disabled={(page + 1) * 25 >= (data.data?.total ?? 0)}
              onClick={() => setPage(page + 1)}
            >
              {messages.common.next}
            </button>
          </div>
        </>
      )}
    </Panel>
  )
}
