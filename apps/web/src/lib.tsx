import { createContext, useContext, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, ArrowRight, Check, Inbox, LoaderCircle, X } from 'lucide-react'
import { messages, statusLabel } from './i18n'

export { date, labels } from './i18n'

const common = messages.common

export function csrf() {
  return (
    document.cookie
      .split('; ')
      .find((s) => s.startsWith('aegis_csrf='))
      ?.split('=')[1] ?? ''
  )
}
export class ApiError extends Error {
  readonly requestId: string | null

  constructor(message: string, requestId?: string) {
    super(message)
    this.requestId =
      typeof requestId === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)
        ? requestId
        : null
  }
}

let workspaceLifetime = new AbortController()
let activeWorkspace: string | null = null

export function setRequestWorkspace(workspace: string | null) {
  if (workspace === activeWorkspace) return
  workspaceLifetime.abort()
  workspaceLifetime = new AbortController()
  activeWorkspace = workspace
}

export function suspendWorkspaceRequests() {
  workspaceLifetime.abort()
}

function requestSignal(signal?: AbortSignal | null) {
  return signal ? AbortSignal.any([workspaceLifetime.signal, signal]) : workspaceLifetime.signal
}

function checkWorkspaceAccess(response: Response) {
  if (response.headers?.get('X-AEGIS-Workspace-Access') === 'denied') {
    window.dispatchEvent(new Event('aegis-workspace-denied'))
  }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const signal = requestSignal(options.signal)
  const workspace = activeWorkspace
  signal.throwIfAborted()
  const response = await fetch(`/api/v1${path}`, {
    ...options,
    signal,
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Aegis-Request': 'browser',
      'X-CSRF-Token': csrf(),
      ...options.headers,
      ...(workspace ? { 'X-Aegis-Workspace': workspace } : {}),
    },
  })
  signal.throwIfAborted()
  if (!response.ok) {
    checkWorkspaceAccess(response)
    if (response.status === 401 && path !== '/auth/login') {
      window.dispatchEvent(new Event('aegis-session-ended'))
    }
    const error = await response.json().catch(() => null)
    throw new ApiError(
      error?.error?.message ?? common.httpError(response.status),
      error?.error?.request_id ?? response.headers?.get('X-Request-ID'),
    )
  }
  const value = response.status === 204 ? (undefined as T) : await response.json()
  signal.throwIfAborted()
  return value
}
export function useData<T>(path: string, interval: number | false = false) {
  return useQuery({
    queryKey: [path],
    queryFn: ({ signal }) => api<T>(path, { signal }),
    refetchInterval: interval,
    retry: 1,
  })
}
export function navigate(path: string) {
  window.location.hash = path
}
export const terminal = [
  'COMPLETED',
  'REJECTED',
  'FAILED',
  'TIMED_OUT',
  'CANCELLED',
  'CLEANUP_FAILED',
]
export function Badge({ value }: { value: string }) {
  return (
    <span className={`badge status-${value}`}>
      <span className="status-dot" aria-hidden="true" />
      {statusLabel(value)}
    </span>
  )
}
export function Empty({
  title = common.noResults,
  children,
}: {
  title?: string
  children?: ReactNode
}) {
  return (
    <div className="empty">
      <span className="empty-icon" aria-hidden="true">
        <Inbox size={26} strokeWidth={1.5} />
      </span>
      <h3>{title}</h3>
      <p>{children ?? common.noDataYet}</p>
    </div>
  )
}
export function Loading() {
  return (
    <div className="loading" role="status">
      <LoaderCircle className="spin" size={18} aria-hidden="true" /> {common.loading}
    </div>
  )
}
export function Failure({ error }: { error: Error }) {
  return (
    <div className="notice danger" role="alert">
      <AlertCircle size={18} aria-hidden="true" />
      {error.message}
    </div>
  )
}
export function Panel({
  title,
  subtitle,
  action,
  children,
  className = '',
}: {
  title?: string
  subtitle?: string
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`panel ${className}`}>
      {title && (
        <header className="panel-heading">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          {action}
        </header>
      )}
      {children}
    </section>
  )
}
export function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string
  title: string
  description: string
  action?: ReactNode
}) {
  return (
    <div className="page-heading">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  )
}
export function Modal({
  title,
  onClose,
  children,
  variant,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  variant?: 'navigation'
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      className={variant === 'navigation' ? 'modal modal-navigation' : 'modal'}
      aria-labelledby={titleId}
    >
      <div className="modal-heading">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="icon-button" aria-label={common.close} onClick={onClose}>
          <X size={20} aria-hidden="true" />
        </button>
      </div>
      {children}
    </dialog>
  )
}
export function TableScroll({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="table-scroll" role="region" aria-label={label} tabIndex={0}>
      <table>
        <caption className="sr-only">{label}</caption>
        {children}
      </table>
    </div>
  )
}
export const NoticeContext = createContext<(message: string, error?: boolean) => void>(() => {})
export function useAction() {
  const [busy, setBusy] = useState(false),
    notify = useContext(NoticeContext),
    cache = useQueryClient()
  const run = async (task: () => Promise<unknown>, message = common.actionComplete) => {
    setBusy(true)
    try {
      await task()
      await cache.invalidateQueries()
      notify(message)
    } catch (error) {
      notify(error instanceof Error ? error.message : common.actionFailed, true)
    } finally {
      setBusy(false)
    }
  }
  return { busy, run }
}
export function Submit({
  busy,
  disabled,
  children,
}: {
  busy: boolean
  disabled?: boolean
  children: ReactNode
}) {
  return (
    <button type="submit" className="button primary" disabled={busy || disabled}>
      {busy ? <LoaderCircle size={17} className="spin" /> : <Check size={17} />} {children}
    </button>
  )
}
export function Go({ to, children }: { to: string; children: ReactNode }) {
  return (
    <a className="text-link" href={`#${to}`}>
      {children}
      <ArrowRight size={15} />
    </a>
  )
}
export async function downloadFile(path: string, filename: string, caller?: AbortSignal) {
  const signal = requestSignal(caller)
  const workspace = activeWorkspace
  signal.throwIfAborted()
  const response = await fetch(`/api/v1${path}`, {
    credentials: 'same-origin',
    signal,
    ...(workspace ? { headers: { 'X-Aegis-Workspace': workspace } } : {}),
  })
  signal.throwIfAborted()
  if (!response.ok) {
    checkWorkspaceAccess(response)
    const error = await response.json().catch(() => null)
    throw new Error(error?.error?.message ?? common.reportExportFailed)
  }
  if (
    filename.endsWith('.pdf') &&
    response.headers.get('content-type')?.split(';')[0] !== 'application/pdf'
  ) {
    throw new Error(common.invalidPdf)
  }
  const blob = await response.blob()
  signal.throwIfAborted()
  const url = URL.createObjectURL(blob),
    link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadReport(runId: string, format: 'json' | 'html' | 'pdf') {
  return downloadFile(`/reports/${runId}?format=${format}`, `aegis-${runId}.${format}`)
}
