import { Globe } from 'lucide-react'
import { languages, saveLocale, useLocale, type Locale, translate } from './i18n'

export function LanguageSelector() {
  const locale = useLocale()
  return (
    <div className="language-selector">
      <Globe size={15} aria-hidden="true" />
      <select
        aria-label={translate('language')}
        value={locale}
        onChange={(event) => saveLocale(event.target.value as Locale)}
      >
        {languages.map(({ id, name }) => (
          <option key={id} value={id} lang={id}>
            {name}
          </option>
        ))}
      </select>
    </div>
  )
}
