import { translate, useLocale } from './i18n'
import { lazy, Suspense, useState } from 'react'
import {
  ArrowRight,
  Eye,
  EyeOff,
  Fingerprint,
  LoaderCircle,
  LockKeyhole,
  Radio,
  Shield,
  ShieldCheck,
  Target,
} from 'lucide-react'
import { api } from './lib'
import { LanguageSelector } from './LanguageSelector'
import type { User } from './types'

const LoginPlasma = lazy(() => import('./LoginPlasma'))

export default function Login({
  onLogin,
  message,
}: {
  onLogin: (user: User) => void | Promise<void>
  message?: string
}) {
  useLocale()
  const [username, setUsername] = useState(''),
    [password, setPassword] = useState('')
  const [needsFactor, setNeedsFactor] = useState(false),
    [factor, setFactor] = useState('')
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [visible, setVisible] = useState(false)
  return (
    <div className="login-page">
      <Suspense fallback={null}>
        <LoginPlasma />
      </Suspense>
      <header className="login-header">
        <LanguageSelector />
      </header>
      <div className="login-layout">
        <section className="login-brand" aria-label={translate('aboutGis')}>
          <h1>ÆGIS</h1>
          <p className="product-expansion" lang="en">
            {translate('productExpansion')}
          </p>
          <div className="defense-visual" aria-hidden="true">
            <div className="defense-orbit orbit-outer" />
            <div className="defense-orbit orbit-inner" />
            <div className="defense-core">
              <Shield size={64} strokeWidth={1} />
              <span>Æ</span>
            </div>
            <span className="orbit-node node-offensive">
              <Target size={16} /> {translate('diagramSimulate')}
            </span>
            <span className="orbit-node node-defensive">
              <Radio size={16} /> {translate('diagramObserve')}
            </span>
            <span className="orbit-node node-validation">
              <ShieldCheck size={16} /> {translate('diagramValidate')}
            </span>
          </div>
        </section>
        <section className="login-access">
          <form
            className="login-card"
            aria-label={translate('signInToTheConsole')}
            onSubmit={async (event) => {
              event.preventDefault()
              if (busy) return
              setBusy(true)
              setError('')
              try {
                const result = await api<{ user: User } | { mfa_required: true }>('/auth/login', {
                  method: 'POST',
                  body: JSON.stringify({ username, password, ...(needsFactor ? { factor } : {}) }),
                })
                if ('mfa_required' in result) {
                  setNeedsFactor(true)
                  return
                }
                setPassword('')
                await onLogin(result.user)
              } catch (err) {
                setError((err as Error).message)
              } finally {
                setFactor('')
                setBusy(false)
              }
            }}
          >
            <span className="login-access-icon">
              <Fingerprint size={25} strokeWidth={1.5} />
            </span>
            <span className="eyebrow">{translate('securityValidation')}</span>
            <h2>{translate('welcomeToGis')}</h2>
            <p>{translate('signInWithYourAccountToAccessThe')}</p>
            {message && (
              <div className="notice" role="status">
                {message}
              </div>
            )}
            <label>
              {translate('username')}
              <input
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                placeholder={translate('yourUsername')}
                value={username}
                onChange={(event) => {
                  setUsername(event.target.value)
                  setNeedsFactor(false)
                  setFactor('')
                }}
                disabled={busy}
              />
            </label>
            <label htmlFor="login-password">{translate('password')}</label>
            <div className="password-field">
              <input
                id="login-password"
                type={visible ? 'text' : 'password'}
                autoComplete="current-password"
                required
                placeholder={translate('yourPassword')}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={busy}
                aria-describedby={error ? 'login-error' : undefined}
              />
              <button
                type="button"
                className="icon-button"
                aria-label={visible ? translate('hidePassword') : translate('showPassword')}
                aria-pressed={visible}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            {needsFactor && (
              <label>
                {translate('authenticatorOrRecoveryCode')}
                <input
                  type="text"
                  autoComplete="one-time-code"
                  autoCapitalize="none"
                  spellCheck={false}
                  autoFocus
                  required
                  maxLength={32}
                  value={factor}
                  onChange={(event) => setFactor(event.target.value.trim())}
                  disabled={busy}
                />
              </label>
            )}
            {error && (
              <div id="login-error" className="notice danger" role="alert">
                {error}
              </div>
            )}
            <button disabled={busy} className="button primary" type="submit">
              {busy ? (
                <>
                  <LoaderCircle size={17} className="spin" />
                  {translate('signingIn')}
                </>
              ) : (
                <>
                  {translate('signIn')}
                  <ArrowRight size={17} />
                </>
              )}
            </button>
            <div className="login-security">
              <LockKeyhole size={14} />
              <span>{translate('accessRestrictedToAuthorisedAccounts')}</span>
            </div>
          </form>
        </section>
      </div>
    </div>
  )
}
