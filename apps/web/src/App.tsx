import { useEffect, useRef, useState } from 'react'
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
  Shield,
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
  workspaceFromUrl,
} from './lib'
import { LEGACY_WORKSPACE, WorkspacePicker, type Workspace } from './Workspaces'
import type { User } from './types'
import { Catalog, TestLibrary } from './Catalog'
import { Campaigns, Executions, ExecutionDetail, CoveragePage, Reports } from './Operations'
import { Laboratories, Rules, Settings } from './Management'
import { Scheduling } from './Scheduling'
import OperationalDiagnostics from './OperationalDiagnostics'

import Overview from './Overview'
import Login from './Login'
import { Brand } from './Brand'
import { QuickNavigation } from './QuickNavigation'

const navigation = [
  {
    group: 'PRINCIPAL',
    items: [
      { id: 'overview', label: 'Visão geral', icon: LayoutDashboard },
      { id: 'attack', label: 'Matriz ATT&CK', icon: Grid2X2 },
    ],
  },
  {
    group: 'OPERAÇÕES',
    items: [
      { id: 'tests', label: 'Biblioteca de testes', icon: BookOpen },
      { id: 'campaigns', label: 'Campanhas', icon: Layers },
      { id: 'executions', label: 'Execuções', icon: Activity },
      { id: 'schedules', label: 'Agendamentos', icon: CalendarClock },
      { id: 'operations', label: 'Diagnóstico operacional', icon: Gauge },
    ],
  },
  {
    group: 'DETECÇÃO',
    items: [
      { id: 'coverage', label: 'Cobertura de detecção', icon: ShieldCheck },
      { id: 'rules', label: 'Regras Sigma', icon: Workflow },
      { id: 'reports', label: 'Relatórios', icon: FileChartColumn },
    ],
  },
  {
    group: 'AMBIENTE',
    items: [
      { id: 'labs', label: 'Laboratórios', icon: FlaskConical },
      { id: 'settings', label: 'Configurações', icon: Settings2 },
    ],
  },
]

export default function App() {
  const [route, setRoute] = useState(location.hash.slice(1) || 'overview'),
    [mobile, setMobile] = useState(false)
  const sidebarRef = useRef<HTMLElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const menuRef = useRef<HTMLButtonElement>(null)
  const [quickNav, setQuickNav] = useState(false)
  const [notice, setNotice] = useState<{ message: string; error: boolean } | null>(null)
  const [sessionMessage, setSessionMessage] = useState('')
  const user = useData<User>('/auth/me', 30000),
    cache = useQueryClient()
  const memberships = useQuery({
    queryKey: ['/workspaces', user.data?.id],
    queryFn: ({ signal }) => api<{ items: Workspace[] }>('/workspaces', { signal }),
    enabled: !!user.data,
    refetchInterval: 30000,
    refetchOnWindowFocus: 'always',
  })
  const [switching, setSwitching] = useState(false)
  const [accessDenied, setAccessDenied] = useState(false)
  const workspaceId = workspaceFromUrl()
  const choices = memberships.data?.items ?? []
  const workspace = choices.find((item) => item.id === (workspaceId ?? LEGACY_WORKSPACE))
  const workspaceReady = !!workspace && !accessDenied && !switching && !memberships.isError
  useEffect(() => {
    const denied = () => {
      setAccessDenied(true)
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
  }, [cache])
  function switchWorkspace(identifier: string) {
    const target = new URL(location.href)
    target.searchParams.set('workspace', identifier)
    target.hash = 'overview'
    setSwitching(true)
    suspendWorkspaceRequests()
    void cache.cancelQueries()
    cache.clear()
    if (target.search === location.search) {
      history.replaceState(null, '', target.href)
      location.reload()
    } else {
      location.assign(target.href)
    }
  }
  useEffect(() => {
    const ended = (event: Event) => {
      // An anonymous response is not a session transition. Keep the observed
      // identity query attached so a subsequent successful login can update it.
      if (!cache.getQueryData(['/auth/me'])) return
      setSessionMessage((event as CustomEvent<string>).detail)
      setMobile(false)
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
      setMobile(false)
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
    if (!workspaceReady || mobile) return
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setQuickNav((open) => !open)
      }
    }
    addEventListener('keydown', shortcut)
    return () => removeEventListener('keydown', shortcut)
  }, [workspaceReady, mobile])
  useEffect(() => {
    if (!mobile) return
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
      if (event.key === 'Escape') setMobile(false)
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
    const desktop = window.matchMedia('(min-width: 851px)')
    const resize = () => {
      if (desktop.matches) setMobile(false)
    }
    desktop.addEventListener('change', resize)
    addEventListener('keydown', keydown)
    return () => {
      document.body.style.overflow = previousOverflow
      removeEventListener('keydown', keydown)
      desktop.removeEventListener('change', resize)
      menuRef.current?.focus()
    }
  }, [mobile])
  useEffect(() => {
    if (workspaceReady) {
      mainRef.current?.focus({ preventScroll: true })
      window.scrollTo({ top: 0 })
    }
  }, [route, workspaceReady])
  if (user.isLoading || switching)
    return (
      <div className="fullscreen">
        <Loading />
      </div>
    )
  if (!user.data)
    return (
      <Login
        message={sessionMessage}
        onLogin={async (authenticatedUser) => {
          await cache.cancelQueries()
          cache.removeQueries({ predicate: (query) => query.queryKey[0] !== '/auth/me' })
          cache.setQueryData(['/auth/me'], authenticatedUser)
          setSessionMessage('')
          setAccessDenied(false)
        }}
      />
    )
  const logout = async () => {
    await api('/auth/logout', { method: 'POST' })
    suspendWorkspaceRequests()
    cache.clear()
    const target = new URL(location.href)
    target.searchParams.delete('workspace')
    target.hash = 'overview'
    history.replaceState(null, '', target.href)
    location.reload()
  }
  if (memberships.isLoading)
    return (
      <div className="fullscreen">
        <Loading />
      </div>
    )
  if (memberships.isError || accessDenied || !workspace)
    return (
      <div className="fullscreen workspace-access">
        {memberships.error ? (
          <>
            <Failure error={memberships.error} />
            <button className="button" onClick={() => void memberships.refetch()}>
              Tentar novamente
            </button>
          </>
        ) : (
          <>
            <h1>
              {accessDenied || workspaceId
                ? 'Acesso ao workspace indisponível'
                : choices.length
                  ? 'Selecione um workspace'
                  : 'Conta sem workspace'}
            </h1>
            {choices.length ? (
              <WorkspacePicker choices={choices} value="" onChange={switchWorkspace} />
            ) : (
              <p>A conta precisa de uma associação ativa a um workspace.</p>
            )}
          </>
        )}
        <button
          className="button"
          onClick={() =>
            void logout().catch((error) => setNotice({ message: String(error), error: true }))
          }
        >
          Sair
        </button>
        {notice && <p role="alert">{notice.message}</p>}
      </div>
    )
  const scopedUser = { ...user.data, role: workspace.role }
  const canDiagnose = scopedUser.role === 'operator' || scopedUser.role === 'administrator'
  const visibleNavigation = canDiagnose
    ? navigation
    : navigation.map((group) => ({
        ...group,
        items: group.items.filter((item) => item.id !== 'operations'),
      }))
  const page = route.split(/[/?]/)[0],
    title =
      visibleNavigation.flatMap((g) => g.items).find((n) => n.id === page)?.label ?? 'Execução'
  return (
    <NoticeContext.Provider value={(message, error = false) => setNotice({ message, error })}>
      <div className="app-shell">
        <a
          className="skip-link"
          href="#main"
          inert={mobile}
          onClick={(event) => {
            event.preventDefault()
            mainRef.current?.focus()
          }}
        >
          Pular para o conteúdo
        </a>
        {mobile && (
          <button
            className="mobile-backdrop"
            aria-label="Fechar navegação"
            tabIndex={-1}
            onClick={() => setMobile(false)}
          />
        )}
        <aside
          ref={sidebarRef}
          id="workspace-navigation"
          className={`sidebar ${mobile ? 'mobile-open' : ''}`}
          role={mobile ? 'dialog' : undefined}
          aria-modal={mobile || undefined}
          aria-label="Menu do workspace"
        >
          <button
            className="icon-button sidebar-close"
            aria-label="Fechar menu"
            onClick={() => setMobile(false)}
          >
            <X size={20} />
          </button>
          <a href="#overview" aria-label="AEGIS — Visão geral" onClick={() => setMobile(false)}>
            <Brand subtitle />
          </a>
          <div className="workspace">
            <span className="workspace-avatar">A</span>
            <div className="workspace-choice">
              <WorkspacePicker choices={choices} value={workspace.id} onChange={switchWorkspace} />
            </div>
          </div>
          <nav aria-label="Navegação principal">
            {visibleNavigation.map((group) => (
              <div className="nav-group" key={group.group}>
                <p>{group.group}</p>
                {group.items.map((item) => (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    onClick={() => setMobile(false)}
                    className={`nav-item ${page === item.id ? 'active' : ''}`}
                    aria-current={page === item.id ? 'page' : undefined}
                  >
                    <item.icon size={18} />
                    {item.label}
                    {page === item.id && <span className="nav-active-dot" />}
                  </a>
                ))}
              </div>
            ))}
          </nav>
          <div className="sidebar-note">
            <ShieldCheck size={20} />
            <strong>Evidências, em primeiro lugar.</strong>
            <p>Simule. Observe. Valide. Evolua.</p>
            <span>
              ÆGIS <span className="version">v0.2.0</span>
            </span>
          </div>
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
              aria-label="Sair"
            >
              <LogOut size={17} />
            </button>
          </div>
        </aside>
        <div className="main-shell" inert={mobile}>
          <header className="topbar">
            <div className="breadcrumb">
              <button
                ref={menuRef}
                className="icon-button mobile-menu"
                aria-label={mobile ? 'Fechar menu' : 'Abrir menu'}
                aria-expanded={mobile}
                aria-controls="workspace-navigation"
                onClick={() => setMobile(!mobile)}
              >
                <Menu size={20} />
              </button>
              <Shield size={16} />
              <span>Console</span>
              <ChevronRight size={14} />
              <div className="workspace-breadcrumb">
                <span className="workspace-mobile-name" title={workspace.name}>
                  {workspace.name}
                </span>
                <strong>{title}</strong>
              </div>
            </div>
            <div className="topbar-actions">
              <button
                className="quick-nav-trigger"
                onClick={() => setQuickNav(true)}
                aria-label="Buscar página"
              >
                <Search size={16} />
                <span>Ir para uma página</span>
                <kbd>Ctrl K</kbd>
              </button>
              <span className="local-pill">
                <Monitor size={14} />
                <span>Ambiente local</span>
              </span>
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
              <Settings user={scopedUser} account={user.data} workspace={workspace} />
            ) : (
              <Empty title="Página não encontrada">
                <Go to="overview">Voltar à visão geral</Go>
              </Empty>
            )}
          </main>
          <footer>
            ÆGIS · Purple Team Automation & Detection Validation
            <span>Uso exclusivo em ambientes autorizados</span>
          </footer>
        </div>
        {quickNav && (
          <QuickNavigation groups={visibleNavigation} onClose={() => setQuickNav(false)} />
        )}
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
              aria-label="Dispensar mensagem"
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
