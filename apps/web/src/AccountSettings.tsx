import { countMessage, translate } from './i18n'
import { useState } from 'react'
import { api, date, Failure, Loading, Modal, Panel, Submit, useAction, useData } from './lib'
import type { User } from './types'

type Sessions = { total: number; items: { expires_at: string; current: boolean }[] }
type MfaStatus = { available: boolean; enabled: boolean; recovery_setup: boolean }

export function endSession(message: string) {
  window.dispatchEvent(new CustomEvent('aegis-session-ended', { detail: message }))
}

export function AccountSettings({ user }: { user: User }) {
  const [changing, setChanging] = useState(false)
  const mfa = useData<MfaStatus>('/auth/mfa')
  return (
    <Panel
      title={translate('myAccount')}
      subtitle={translate('passwordAndPersonalSessions', user.username)}
    >
      <div className="account-controls">
        <button className="button" onClick={() => setChanging(true)}>
          {translate('changeMyPassword')}
        </button>
        <SessionsControl user={user} self />
        {mfa.isLoading ? (
          <Loading />
        ) : mfa.error ? (
          <Failure error={mfa.error} />
        ) : mfa.data?.available ? (
          <MfaSettings status={mfa.data} />
        ) : mfa.data?.enabled ? (
          <p role="status">{translate('twoStepAuthenticationNotAvailableAtThisInstallation')}</p>
        ) : null}
      </div>
      {changing && (
        <PasswordForm mfaEnabled={mfa.data?.enabled} onClose={() => setChanging(false)} />
      )}
    </Panel>
  )
}

function PasswordForm({
  target,
  mfaEnabled,
  onClose,
}: {
  target?: User
  mfaEnabled?: boolean
  onClose: () => void
}) {
  const [current, setCurrent] = useState(''),
    [password, setPassword] = useState(''),
    [confirmation, setConfirmation] = useState(''),
    [code, setCode] = useState(''),
    { busy, run } = useAction()
  const own = !target
  return (
    <Modal
      title={own ? translate('changeMyPassword') : translate('resetPassword', target.username)}
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (password !== confirmation) return
          void run(async () => {
            try {
              await api(own ? '/auth/password' : `/users/${target.id}/password`, {
                method: 'POST',
                body: JSON.stringify(
                  own
                    ? {
                        current_password: current,
                        new_password: password,
                        confirm: true,
                        ...(mfaEnabled ? { mfa_code: code } : {}),
                      }
                    : { new_password: password, confirm: true },
                ),
              })
              onClose()
              if (own) endSession(translate('passwordChangedEnterTheNewPasswordAgain'))
            } finally {
              setCurrent('')
              setPassword('')
              setConfirmation('')
              setCode('')
            }
          }, translate('redefinedPasswordAccountSessionsAreClosed'))
        }}
      >
        <fieldset disabled={busy}>
          {own && (
            <label>
              {translate('currentPassword')}
              <input
                type="password"
                required
                maxLength={128}
                autoComplete="current-password"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
              />
            </label>
          )}
          {own && mfaEnabled && <AuthenticatorCode code={code} setCode={setCode} />}
          <label>
            {translate('newPassword')}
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
            {translate('confirmNewPassword')}
            <input
              type="password"
              required
              minLength={12}
              maxLength={128}
              autoComplete="new-password"
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
            />
          </label>
          {confirmation && password !== confirmation && (
            <p role="alert">{translate('passwordsShouldBeTheSame')}</p>
          )}
          <p>{translate('allSessionsOfThisAccountWillBeTerminated')}</p>
          <Submit busy={busy} disabled={password !== confirmation}>
            {translate('confirmPasswordExchange')}
          </Submit>
        </fieldset>
      </form>
    </Modal>
  )
}

function AuthenticatorCode({ code, setCode }: { code: string; setCode: (value: string) => void }) {
  return (
    <label>
      {translate('currentCodeOfTheAuthenticatorApplication')}
      <input
        autoComplete="one-time-code"
        inputMode="numeric"
        pattern="[0-9]{6}"
        maxLength={6}
        required
        value={code}
        onChange={(event) => setCode(event.target.value)}
      />
    </label>
  )
}

function MfaSettings({ status }: { status: MfaStatus }) {
  const [action, setAction] = useState<'setup' | 'remove' | null>(null)
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [setup, setSetup] = useState<{ setup_token: string; secret: string } | null>(null)
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([])
  const { busy, run } = useAction()

  function close() {
    setAction(null)
    setPassword('')
    setCode('')
    setSetup(null)
    setRecoveryCodes([])
  }

  return (
    <div className="session-controls">
      <h3>{translate('twoStepAuthentication')}</h3>
      <p>{status.enabled ? translate('active') : translate('inactive')}</p>
      {status.recovery_setup && (
        <p role="status">{translate('registerANewAuthenticatorWhileThisRecoverySession')}</p>
      )}
      <button className="button" onClick={() => setAction('setup')}>
        {status.enabled
          ? translate('replaceAuthenticator')
          : translate('enableTwoStepAuthentication')}
      </button>
      {status.enabled && (
        <button className="button" onClick={() => setAction('remove')}>
          {translate('disableTwoStepAuthentication')}
        </button>
      )}
      {action && (
        <Modal
          title={
            action === 'remove'
              ? translate('disableTwoStepAuthentication')
              : translate('configureAuthenticator')
          }
          onClose={() => {
            if (!busy) close()
          }}
        >
          {recoveryCodes.length > 0 ? (
            <>
              <p>{translate('saveTheseCodesInASafePlaceEach')}</p>
              <ul aria-label={translate('recoveryCodes')}>
                {recoveryCodes.map((item) => (
                  <li key={item}>
                    <code>{item}</code>
                  </li>
                ))}
              </ul>
              <button className="button primary" onClick={close}>
                {translate('finish')}
              </button>
            </>
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault()
                void run(async () => {
                  try {
                    if (setup) {
                      const result = await api<{ recovery_codes: string[] }>('/auth/mfa/confirm', {
                        method: 'POST',
                        body: JSON.stringify({ setup_token: setup.setup_token, code }),
                      })
                      setSetup(null)
                      setRecoveryCodes(result.recovery_codes)
                    } else if (action === 'remove') {
                      await api('/auth/mfa/remove', {
                        method: 'POST',
                        body: JSON.stringify({ current_password: password, code, confirm: true }),
                      })
                      close()
                      endSession(translate('authenticatorRemoved'))
                    } else {
                      setSetup(
                        await api('/auth/mfa/setup', {
                          method: 'POST',
                          body: JSON.stringify({
                            current_password: password,
                            ...(code ? { code } : {}),
                          }),
                        }),
                      )
                    }
                  } finally {
                    setPassword('')
                    setCode('')
                  }
                })
              }}
            >
              <fieldset disabled={busy}>
                {setup ? (
                  <>
                    <p>{translate('addATimeBasedAccountToTheApplication')}</p>
                    <p>
                      <code aria-label={translate('authenticatorKey')}>{setup.secret}</code>
                    </p>
                  </>
                ) : (
                  <label>
                    {translate('currentPassword')}
                    <input
                      type="password"
                      autoComplete="current-password"
                      maxLength={128}
                      required
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                    />
                  </label>
                )}
                {(setup || action === 'remove' || (status.enabled && !status.recovery_setup)) && (
                  <AuthenticatorCode code={code} setCode={setCode} />
                )}
                <Submit busy={busy}>
                  {setup || action === 'remove' ? translate('confirm') : translate('continue')}
                </Submit>
              </fieldset>
            </form>
          )}
        </Modal>
      )}
    </div>
  )
}

export function SessionsControl({ user, self }: { user: User; self: boolean }) {
  const data = useData<Sessions>(`/users/${user.id}/sessions`),
    [confirming, setConfirming] = useState(false),
    { busy, run } = useAction()
  return (
    <div className="session-controls">
      <h3>
        {translate('sessionsOf')} {user.username}
      </h3>
      {data.isLoading ? (
        <Loading />
      ) : data.error ? (
        <Failure error={data.error} />
      ) : (
        <>
          <p>{countMessage('sessions', data.data?.total ?? 0)}</p>
          <ul>
            {data.data?.items.map((s, i) => (
              <li key={i}>
                {translate('expiresIn')} {date(s.expires_at)}
                {s.current ? translate('thisSession') : ''}
              </li>
            ))}
          </ul>
          <button
            className="button"
            disabled={busy || !data.data?.total}
            onClick={() => setConfirming(true)}
          >
            {translate('closeAllSessions')}
          </button>
        </>
      )}
      {confirming && (
        <Modal
          title={translate('endingSessions', user.username)}
          onClose={() => {
            if (!busy) setConfirming(false)
          }}
        >
          <p>
            {self
              ? translate('youLlNeedToGoInAgain')
              : translate('theAccountWillNeedToComeInAgain')}{' '}
            {translate('noPasswordWillBeChanged')}
          </p>
          <button
            className="button danger"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await api(`/users/${user.id}/sessions/revoke`, {
                  method: 'POST',
                  body: JSON.stringify({ confirm: true }),
                })
                setConfirming(false)
                if (self) endSession(translate('sessionsAreClosedComeInAgainToContinue'))
              }, translate('sessionsAreClosed'))
            }
          >
            {translate('confirmClosing')}
          </button>
        </Modal>
      )}
    </div>
  )
}

export function UserMaintenance({
  target,
  current,
  onClose,
}: {
  target: User
  current: User
  onClose: () => void
}) {
  const [role, setRole] = useState(target.role),
    [active, setActive] = useState(target.active),
    [confirmed, setConfirmed] = useState(false),
    [password, setPassword] = useState(false),
    { busy, run } = useAction()
  const self = target.id === current.id
  return (
    <Modal
      title={translate('administer', target.username)}
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            await api(`/users/${target.id}`, {
              method: 'PATCH',
              body: JSON.stringify({ role, active, confirm: true }),
            })
            onClose()
            if (self && (role !== target.role || active !== target.active))
              endSession(translate('accountUpdatedComeInAgainToContinue'))
          }, translate('accountUpdatedAffectedSessionsClosed'))
        }}
      >
        <fieldset disabled={busy}>
          <label>
            {translate('roleOfAccount')}
            <select
              value={role}
              onChange={(e) => {
                setRole(e.target.value as User['role'])
                setConfirmed(false)
              }}
            >
              <option value="viewer">{translate('viewer')}</option>
              <option value="operator">{translate('operator')}</option>
              <option value="administrator">{translate('administrator')}</option>
            </select>
          </label>
          <label className="account-confirm">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => {
                setActive(e.target.checked)
                setConfirmed(false)
              }}
            />
            {translate('activeAccount')}
          </label>
          <p>{translate('changingPaperOrSituationClosesAllSessionsOf')}</p>
          <label className="account-confirm">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            {translate('iConfirmTheChangeIn')} {target.username}
          </label>
          <Submit
            busy={busy}
            disabled={!confirmed || (role === target.role && active === target.active)}
          >
            {translate('saveAccount')}
          </Submit>
        </fieldset>
      </form>
      {!self && (
        <button className="button" disabled={busy} onClick={() => setPassword(true)}>
          {translate('resetPasswordOfThisAccount')}
        </button>
      )}
      <SessionsControl user={target} self={self} />
      {password && <PasswordForm target={target} onClose={() => setPassword(false)} />}
    </Modal>
  )
}
