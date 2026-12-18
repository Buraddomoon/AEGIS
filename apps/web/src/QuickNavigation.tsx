import { countMessage, translate } from './i18n'
import { useEffect, useRef, useState } from 'react'
import type { LucideIcon } from 'lucide-react'
import { ArrowUpRight, Search } from 'lucide-react'
import { Modal } from './lib'

type Group = { group: string; items: { id: string; label: string; icon: LucideIcon }[] }
const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

export function QuickNavigation({ groups, onClose }: { groups: Group[]; onClose: () => void }) {
  const [search, setSearch] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    inputRef.current?.focus()
  }, [])
  const matches = groups
    .flatMap((group) => group.items.map((item) => ({ ...item, group: group.group })))
    .filter((item) => normalize(`${item.label} ${item.group}`).includes(normalize(search.trim())))
  return (
    <Modal title={translate('goToAPage')} onClose={onClose} variant="navigation">
      <div className="quick-nav-search">
        <Search size={18} aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          aria-label={translate('searchPages')}
          placeholder={translate('campaignsReports')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && matches.length) {
              event.preventDefault()
              window.location.hash = matches[0].id
              onClose()
            }
          }}
        />
      </div>
      <p className="sr-only" role="status">
        {countMessage('pagesFound', matches.length)}
      </p>
      <nav className="quick-nav-results" aria-label={translate('searchResults')}>
        {matches.map((item) => (
          <a key={item.id} href={`#${item.id}`} onClick={onClose}>
            <item.icon size={18} strokeWidth={1.7} aria-hidden="true" />
            <span>
              {item.label}
              <small>{item.group}</small>
            </span>
            <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        ))}
        {!matches.length && (
          <div className="quick-nav-empty">{translate('noPagesFoundTryADifferentSearch')}</div>
        )}
      </nav>
      <div className="quick-nav-help">
        <span>
          <kbd>{translate('enter')}</kbd> {translate('opensTheFirstResult')}
        </span>
        <span>
          <kbd>{translate('esc')}</kbd> {translate('closes')}
        </span>
      </div>
    </Modal>
  )
}
