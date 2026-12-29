import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import App from './App'
import { suspendWorkspaceRequests } from './lib'
import { initializeLanguage } from './i18n'
import { SurfaceEffects } from './SurfaceEffects'
import './style.css'
import './effects.css'
import './console.css'
import './palette.css'

// A history restoration may otherwise show the previous DOM and query cache
// before membership can be checked again.
window.addEventListener('pagehide', (event) => {
  if (!event.persisted) return
  suspendWorkspaceRequests()
  document.documentElement.style.visibility = 'hidden'
})
window.addEventListener('pageshow', (event) => {
  if (event.persisted) window.location.reload()
})

const url = new URL(location.href)
if (url.searchParams.has('workspace')) {
  url.searchParams.delete('workspace')
  history.replaceState(history.state, '', url)
}

initializeLanguage()

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 5000, refetchOnWindowFocus: false } },
})
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <SurfaceEffects />
      <App />
    </QueryClientProvider>
  </React.StrictMode>,
)
