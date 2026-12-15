import { ptBR } from './messages.pt-BR'

export const defaultLocale = 'pt-BR'
export const messages = ptBR
export const labels: Readonly<typeof ptBR.status & Partial<Record<string, string>>> =
  Object.setPrototypeOf(ptBR.status, null)

export function statusLabel(value: string) {
  return labels[value] ?? value
}

function supportedLocale(locale: string) {
  try {
    return Intl.NumberFormat.supportedLocalesOf(locale)[0] ?? defaultLocale
  } catch {
    return defaultLocale
  }
}

const preferenceKey = 'aegis.display-time-zone'
export const timeZones = ['UTC', ...Intl.supportedValuesOf('timeZone')]
const selectableTimeZones = new Set(timeZones)

export function displayTimeZonePreference() {
  try {
    const value = localStorage.getItem(preferenceKey)
    return value && selectableTimeZones.has(value) ? value : ''
  } catch {
    return ''
  }
}

export function saveDisplayTimeZone(value: string) {
  if (value !== '' && !selectableTimeZones.has(value)) return false
  try {
    if (value) localStorage.setItem(preferenceKey, value)
    else localStorage.removeItem(preferenceKey)
    return true
  } catch {
    return false
  }
}

export function browserTimeZone() {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

function dateFormatter(locale: string, timeZone: string) {
  const options = { dateStyle: 'short', timeStyle: 'short' } as const
  try {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone })
  } catch {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' })
  }
}

export function date(
  value: string | null,
  { locale = defaultLocale, timeZone = displayTimeZonePreference() || browserTimeZone() } = {},
) {
  if (!value) return messages.common.unavailable
  // Older UTC payloads may omit an explicit offset.
  const utcWithoutOffset = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/
  const timestamp = new Date(utcWithoutOffset.test(value) ? value + 'Z' : value)
  return Number.isFinite(timestamp.getTime())
    ? dateFormatter(supportedLocale(locale), timeZone).format(timestamp)
    : messages.common.unavailable
}

export function number(value: number, locale = defaultLocale) {
  return Number.isFinite(value)
    ? new Intl.NumberFormat(supportedLocale(locale)).format(value)
    : messages.common.unavailable
}
