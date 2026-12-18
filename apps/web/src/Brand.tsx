import { translate } from './i18n'
import { Shield } from 'lucide-react'

export function Brand({ subtitle = false }: { subtitle?: boolean }) {
  return (
    <span className="brand">
      <span className="brand-mark">
        <Shield size={24} strokeWidth={1.65} aria-hidden="true" />
      </span>
      <span>ÆGIS{subtitle && <small>{translate('purpleTeamPlatform')}</small>}</span>
    </span>
  )
}
