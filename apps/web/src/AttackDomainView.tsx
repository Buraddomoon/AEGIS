import { translate } from './i18n'
import { lazy, Suspense, useState, type ReactNode } from 'react'
import { messages } from './i18n'
import { Loading } from './lib'

const IcsAttack = lazy(() => import('./IcsAttack'))
const domain = 'ics-attack'

export function AttackDomainView({
  children,
  matrix = false,
}: {
  children: ReactNode
  matrix?: boolean
}) {
  const [selected, select] = useState<'enterprise-attack' | typeof domain>('enterprise-attack')
  return (
    <>
      <div className="segmented attack-domain" role="group" aria-label={messages.ics.domain}>
        <button
          type="button"
          aria-pressed={selected === 'enterprise-attack'}
          className={selected === 'enterprise-attack' ? 'selected' : ''}
          onClick={() => select('enterprise-attack')}
        >
          {translate('enterprise')}
        </button>
        <button
          type="button"
          aria-pressed={selected === domain}
          className={selected === domain ? 'selected' : ''}
          onClick={() => select(domain)}
        >
          {translate('ics')}
        </button>
      </div>
      {selected === domain ? (
        <Suspense fallback={<Loading />}>
          <IcsAttack matrix={matrix} />
        </Suspense>
      ) : (
        children
      )}
    </>
  )
}
