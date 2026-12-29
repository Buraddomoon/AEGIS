import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Monitor,
  Search,
  FileChartColumn,
  FlaskConical,
  Gauge,
  Grid2X2,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Radio,
  Settings2,
  ShieldCheck,
  Workflow,
  X,
} from 'lucide-react'
import {
  api,
  Empty,
  Failure,
  Go,
  labels,
  Loading,
  NoticeContext,
  suspendWorkspaceRequests,
  useData,
  setRequestWorkspace,
} from './lib'
import { LEGACY_WORKSPACE, type Workspace } from './Workspaces'
import type { User } from './types'
import { Catalog, TestLibrary } from './Catalog'
import { Campaigns, Executions, ExecutionDetail, CoveragePage, Reports } from './Operations'
import { Laboratories, Rules, Settings } from './Management'
import { Scheduling } from './Scheduling'
import OperationalDiagnostics from './OperationalDiagnostics'

import Overview from './Overview'
import Login from './Login'
import { Brand } from './Brand'
import { LanguageSelector } from './LanguageSelector'
import { messages, translate, useLocale } from './i18n'
import { FieldPopover } from './FieldPopover'
import { QuickNavigation } from './QuickNavigation'
import { useDrawerDrag } from './useDrawerDrag'

const navigation = () => [
  {
    group: translate('main'),
    items: [
      { id: 'overview', label: translate('overview'), icon: LayoutDashboard },
      { id: 'attack', label: translate('attCkMatrix'), icon: Grid2X2 },
    ],
  },
  {
    group: translate('operations'),
    items: [
      { id: 'tests', label: translate('testLibrary'), icon: BookOpen },
      { id: 'campaigns', label: translate('campaigns'), icon: Layers },
      { id: 'executions', label: translate('executions'), icon: Activity },
      { id: 'schedules', label: translate('schedules'), icon: CalendarClock },
      { id: 'operations', label: translate('operationalDiagnostics'), icon: Gauge },
    ],
  },
  {
    group: translate('detection'),
    items: [
      { id: 'coverage', label: translate('detectionCoverage'), icon: ShieldCheck },
      { id: 'rules', label: translate('sigmaRules'), icon: Workflow },
      { id: 'reports', label: translate('reports'), icon: FileChartColumn },
    ],
  },
  {
    group: translate('environment'),
    items: [
      { id: 'labs', label: translate('labs'), icon: FlaskConical },
      { id: 'settings', label: translate('settings'), icon: Settings2 },
    ],
  },
]

export default function App() {
  useLocale()
  const [route, setRoute] = useState(location.hash.slice(1) || 'overview'),
    [menuOpen, setMenuOpen] = useState(false)
  const sidebarRef = useRef<HTMLElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const menuRef = useRef<HTMLButtonElement>(null)
  const menuEdgeRef = useRef<HTMLDivElement>(null)
  const [quickNav, setQuickNav] = useState(false)
  const [notice, setNotice] = useState<{ message: string; error: boolean } | null>(null)
  const [sessionEnded, setSessionEnded] = useState(false)
  const user = useData<User>('/auth/me', 30000),
    cache = useQueryClient()
  const memberships = useQuery({
    queryKey: ['/workspaces', user.data?.id],
    queryFn: ({ signal }) => api<{ items: Workspace[] }>('/workspaces', { signal }),
    enabled: !!user.data,
    refetchInterval: 30000,
    refetchOnWindowFocus: 'always',
  })
  const [activeWorkspace, setActiveWorkspace] = useState<string | null>(null)
  const [deniedWorkspace, setDeniedWorkspace] = useState<string | null>(null)
  const choices = memberships.data?.items ?? []
  const workspace = choices.find((item) => item.id === LEGACY_WORKSPACE) ?? choices[0]
  const targetWorkspace = user.data && !memberships.isError ? (workspace?.id ?? null) : null
  const workspaceReady =
    targetWorkspace !== null &&
    activeWorkspace === targetWorkspace &&
    deniedWorkspace !== targetWorkspace

  useLayoutEffect(() => {
    if (activeWorkspace === targetWorkspace) return
    setRequestWorkspace(targetWorkspace)
    cache.removeQueries({
      predicate: (query) => !['/auth/me', '/workspaces'].includes(String(query.queryKey[0])),
    })
    setActiveWorkspace(targetWorkspace)
    setDeniedWorkspace(null)
  }, [activeWorkspace, targetWorkspace, cache])
  useEffect(() => {
    const denied = () => {
      setDeniedWorkspace(activeWorkspace)
      setQuickNav(false)
      setNotice(null)
      void cache.cancelQueries({ predicate: (query) => query.queryKey[0] !== '/auth/me' })
      cache.removeQueries({
        predicate: (query) => !['/auth/me', '/workspaces'].includes(String(query.queryKey[0])),
      })
      void cache.invalidateQueries({ queryKey: ['/workspaces'] })
    }
    addEventListener('aegis-workspace-denied', denied)
    return () => removeEventListener('aegis-workspace-denied', denied)
  }, [activeWorkspace, cache])
  useEffect(() => {
    const ended = () => {
      // An anonymous response is not a session transition. Keep the observed
      // identity query attached so a subsequent successful login can update it.
      if (!cache.getQueryData(['/auth/me'])) return
      setSessionEnded(true)
      setMenuOpen(false)
      setQuickNav(false)
      setNotice(null)
      void cache.cancelQueries()
      cache.removeQueries({ predicate: (query) => query.queryKey[0] !== '/auth/me' })
      cache.setQueryData(['/auth/me'], null)
    }
    addEventListener('aegis-session-ended', ended)
    return () => removeEventListener('aegis-session-ended', ended)
  }, [cache])
  useEffect(() => {
    const update = () => {
      setRoute(location.hash.slice(1) || 'overview')
      setMenuOpen(false)
    }
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [])
  useEffect(() => {
    if (!notice) return
    const timeout = setTimeout(() => setNotice(null), 7000)
    return () => clearTimeout(timeout)
  }, [notice])
  useEffect(() => {
    if (!workspaceReady || menuOpen) return
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setQuickNav((open) => !open)
      }
    }
    addEventListener('keydown', shortcut)
    return () => removeEventListener('keydown', shortcut)
  }, [workspaceReady, menuOpen])
  useDrawerDrag(sidebarRef, menuEdgeRef, menuOpen, setMenuOpen, workspaceReady)
  useEffect(() => {
    if (!menuOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const focusable = () =>
      Array.from(
        sidebarRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), select:not([disabled])',
        ) ?? [],
      )
    focusable()[0]?.focus()
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
      if (event.key !== 'Tab') return
      const items = focusable(),
        first = items[0],
        last = items.at(-1)
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last?.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first?.focus()
      }
    }
    addEventListener('keydown', keydown)
    return () => {
      document.body.style.overflow = previousOverflow
      removeEventListener('keydown', keydown)
      menuRef.current?.focus()
    }
  }, [menuOpen])
  useEffect(() => {
    if (workspaceReady) {
      mainRef.current?.focus({ preventScroll: true })
      const shell = mainRef.current?.parentElement
      if (shell) shell.scrollTop = 0
    }
  }, [route, workspaceReady])
  if (user.isLoading && !user.isFetched)
    return (
      <div className="fullscreen">
        <Loading />
      </div>
    )
  if (!user.data)
    return (
      <Login
        message={sessionEnded ? messages.common.sessionEnded : undefined}
        onLogin={async (authenticatedUser) => {
          await cache.cancelQueries()
          cache.removeQueries({ predicate: (query) => query.queryKey[0] !== '/auth/me' })
          cache.setQueryData(['/auth/me'], authenticatedUser)
          setSessionEnded(false)
          setDeniedWorkspace(null)
        }}
      />
    )
  const logout = async () => {
    await api('/auth/logout', { method: 'POST' })
    suspendWorkspaceRequests()
    cache.clear()
    const target = new URL(location.href)
    target.hash = 'overview'
    history.replaceState(null, '', target.href)
    location.reload()
  }
  if (memberships.isLoading || (targetWorkspace && activeWorkspace !== targetWorkspace))
    return (
      <div className="fullscreen">
        <Loading />
      </div>
    )
  if (!workspaceReady || !workspace)
    return (
      <div className="fullscreen console-access">
        <LanguageSelector />
        {memberships.error ? (
          <>
            <Failure error={memberships.error} />
            <button className="button" onClick={() => void memberships.refetch()}>
              {translate('tryAgain')}
            </button>
          </>
        ) : (
          <h1>{translate('thisAccountDoesNotHaveAccessToThe')}</h1>
        )}
        <button
          className="button"
          onClick={() =>
            void logout().catch((error) => setNotice({ message: String(error), error: true }))
          }
        >
          {translate('signOut')}
        </button>
        {notice && <p role="alert">{notice.message}</p>}
      </div>
    )
  const scopedUser = { ...user.data, role: workspace.role }
  const canDiagnose = scopedUser.role === 'operator' || scopedUser.role === 'administrator'
  const groups = navigation()
  const visibleNavigation = canDiagnose
    ? groups
    : groups.map((group) => ({
        ...group,
        items: group.items.filter((item) => item.id !== 'operations'),
      }))
  const page = route.split(/[/?]/)[0],
    title =
      visibleNavigation.flatMap((g) => g.items).find((n) => n.id === page)?.label ??
      translate('execution')
  return (
    <NoticeContext.Provider value={(message, error = false) => setNotice({ message, error })}>
      <div className="app-shell">
        <a
          className="skip-link"
          href="#main"
          inert={menuOpen}
          onClick={(event) => {
            event.preventDefault()
            mainRef.current?.focus()
          }}
        >
          {translate('skipToContent')}
        </a>
        {menuOpen && (
          <button
            className="mobile-backdrop"
            aria-label={translate('closeNavigation')}
            tabIndex={-1}
            onClick={() => setMenuOpen(false)}
          />
        )}
        <div
          ref={menuEdgeRef}
          className="menu-edge"
          aria-hidden="true"
          onClick={() => setMenuOpen(true)}
        />
        <aside
          ref={sidebarRef}
          id="console-navigation"
          className={`sidebar ${menuOpen ? 'mobile-open' : ''}`}
          role={menuOpen ? 'dialog' : undefined}
          aria-modal={menuOpen || undefined}
          aria-label={translate('consoleMenu')}
        >
          <button
            className="icon-button sidebar-close"
            aria-label={translate('closeMenu')}
            onClick={() => setMenuOpen(false)}
          >
            <X size={20} />
          </button>
          <a
            href="#overview"
            aria-label={translate('gisOverview')}
            onClick={() => setMenuOpen(false)}
          >
            <Brand subtitle />
          </a>
          <nav aria-label={translate('mainNavigation')}>
            {visibleNavigation.map((group) => (
              <div className="nav-group" key={group.items[0].id}>
                <p>{group.group}</p>
                {group.items.map((item) => (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    onClick={() => setMenuOpen(false)}
                    className={`nav-item ${page === item.id ? 'active' : ''}`}
                    aria-current={page === item.id ? 'page' : undefined}
                  >
                    <item.icon size={18} aria-hidden="true" />
                    {item.label}
                    {page === item.id && <span className="nav-active-dot" />}
                  </a>
                ))}
              </div>
            ))}
          </nav>
          <div className="profile">
            <span className="avatar">{user.data.username.slice(0, 2).toUpperCase()}</span>
            <div>
              {user.data.username}
              <small>{labels[scopedUser.role]}</small>
            </div>
            <button
              onClick={() =>
                void logout().catch((e) => setNotice({ message: String(e), error: true }))
              }
              className="icon-button"
              aria-label={translate('signOut')}
            >
              <LogOut size={17} />
            </button>
          </div>
        </aside>
        <div className="main-shell" inert={menuOpen} tabIndex={-1}>
          <header className="topbar">
            <div className="breadcrumb">
              <button
                ref={menuRef}
                className="icon-button mobile-menu"
                aria-label={menuOpen ? translate('closeMenu') : translate('openMenu')}
                aria-expanded={menuOpen}
                aria-controls="console-navigation"
                onClick={() => setMenuOpen(!menuOpen)}
              >
                <Menu size={20} />
              </button>
              <span>{translate('console')}</span>
              <ChevronRight size={14} />
              <strong>{title}</strong>
            </div>
            <div className="topbar-actions">
              <span className="local-pill">
                <Monitor size={14} />
                <span>{translate('localEnvironment')}</span>
              </span>
              <LanguageSelector />
              <button
                className="quick-nav-trigger"
                onClick={() => setQuickNav(true)}
                aria-label={translate('findAPage')}
              >
                <Search size={16} />
                <span>{translate('goToAPage')}</span>
                <kbd>{translate('ctrlK')}</kbd>
              </button>
            </div>
          </header>
          <main id="main" ref={mainRef} tabIndex={-1}>
            {page === 'overview' ? (
              <Overview user={scopedUser} />
            ) : page === 'attack' ? (
              <Catalog
                canReview={workspace.id === LEGACY_WORKSPACE && user.data.role === 'administrator'}
              />
            ) : page === 'tests' ? (
              <TestLibrary user={scopedUser} />
            ) : page === 'campaigns' ? (
              <Campaigns user={scopedUser} />
            ) : page === 'executions' && route.split('/')[1] ? (
              <ExecutionDetail id={route.split('/')[1]} user={scopedUser} />
            ) : page === 'executions' ? (
              <Executions />
            ) : page === 'schedules' ? (
              <Scheduling user={scopedUser} id={route.split('/')[1]} key={route} />
            ) : page === 'operations' && canDiagnose ? (
              <OperationalDiagnostics />
            ) : page === 'coverage' ? (
              <CoveragePage />
            ) : page === 'reports' ? (
              <Reports />
            ) : page === 'rules' ? (
              <Rules user={scopedUser} />
            ) : page === 'labs' ? (
              <Laboratories user={scopedUser} hostProfiles={workspace.id === LEGACY_WORKSPACE} />
            ) : page === 'settings' ? (
              <Settings
                user={scopedUser}
                account={user.data}
                hostProfiles={workspace.id === LEGACY_WORKSPACE}
              />
            ) : (
              <Empty title={translate('pageNotFound')}>
                <Go to="overview">{translate('backToOverview')}</Go>
              </Empty>
            )}
          </main>
          <footer>
            {translate('gisPurpleTeamAutomationDetectionValidation')}
            <span>{translate('forUseInAuthorisedEnvironmentsOnly')}</span>
          </footer>
          <div className="version-dock">
            <span>{`v${APP_VERSION}`}</span>
          </div>
        </div>
        {quickNav && (
          <QuickNavigation groups={visibleNavigation} onClose={() => setQuickNav(false)} />
        )}
        <FieldPopover />
        <div className="sr-only" role="status">
          {notice && !notice.error ? notice.message : ''}
        </div>
        <div className="sr-only" role="alert">
          {notice?.error ? notice.message : ''}
        </div>
        {notice && (
          <div className={`toast ${notice.error ? 'danger' : ''}`}>
            {notice.error ? <Radio size={18} /> : <CheckCircle2 size={18} />}
            <span aria-hidden="true">{notice.message}</span>
            <button
              className="icon-button"
              aria-label={translate('dismissNotification')}
              onClick={() => setNotice(null)}
            >
              <X size={17} />
            </button>
          </div>
        )}
      </div>
    </NoticeContext.Provider>
  )
}
