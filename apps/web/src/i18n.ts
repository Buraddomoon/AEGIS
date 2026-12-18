import { useSyncExternalStore } from 'react'
import { en } from './messages.en'
import { ptBR } from './messages.pt-BR'
import { ru } from './messages.ru'
import { zhCN } from './messages.zh-CN'

export const languages = [
  { id: 'en', name: 'English' },
  { id: 'pt-BR', name: 'Português' },
  { id: 'zh-CN', name: '中文' },
  { id: 'ru', name: 'Русский' },
] as const

export type Locale = (typeof languages)[number]['id']
export const defaultLocale: Locale = 'en'
const languageKey = 'aegis.display-language'
type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string }
type Catalog = Omit<typeof ptBR, 'counts'> & {
  counts: Record<keyof typeof ptBR.counts, PluralForms>
}
const catalogs: Record<Locale, Catalog> = { en, 'pt-BR': ptBR, 'zh-CN': zhCN, ru }
const observers = new Set<() => void>()

function isLocale(value: string | null): value is Locale {
  return languages.some(({ id }) => id === value)
}

function preferredLocale(): Locale {
  try {
    const stored = localStorage.getItem(languageKey)
    return isLocale(stored) ? stored : defaultLocale
  } catch {
    return defaultLocale
  }
}

let locale = preferredLocale()

export function initializeLanguage() {
  document.documentElement.lang = locale
  window.addEventListener('storage', (event) => {
    if (event.key === languageKey || event.key === null) applyLocale(preferredLocale())
  })
}

function applyLocale(value: Locale) {
  document.documentElement.lang = value
  if (value === locale) return
  locale = value
  for (const observer of observers) observer()
}

export function saveLocale(value: Locale) {
  applyLocale(value)
  try {
    localStorage.setItem(languageKey, value)
  } catch {
    // The current tab can still switch when the browser blocks storage.
  }
}

function subscribe(observer: () => void) {
  observers.add(observer)
  return () => observers.delete(observer)
}

export function useLocale() {
  return useSyncExternalStore(subscribe, () => locale)
}

// Module-level aliases for a message section stay live across language changes.
function section<Key extends keyof typeof ptBR>(key: Key): (typeof ptBR)[Key] {
  return new Proxy(Object.create(null) as (typeof ptBR)[Key], {
    get: (_target, name) => {
      const active = catalogs[locale][key]
      return Object.hasOwn(active, name) ? Reflect.get(active, name) : undefined
    },
  })
}

export const messages = {
  status: section('status'),
  common: section('common'),
  ics: section('ics'),
  lifecycle: section('lifecycle'),
  catalog: section('catalog'),
  trend: section('trend'),
  management: section('management'),
}

export const labels: Readonly<typeof ptBR.status & Partial<Record<string, string>>> =
  messages.status

export function statusLabel(value: string) {
  return labels[value] ?? value
}

export function translate(key: keyof typeof ptBR.ui, ...values: unknown[]) {
  return interpolate(catalogs[locale].ui[key], values)
}

function interpolate(template: string, values: unknown[]) {
  return template.replace(/\{(\d+)\}/g, (_, index: string) => {
    const value = values[Number(index)]
    return typeof value === 'number' ? number(value) : String(value ?? '')
  })
}

export function countMessage(key: keyof typeof ptBR.counts, count: number) {
  const forms = catalogs[locale].counts[key]
  // Brazilian Portuguese count labels use the plural with an explicit zero.
  const category =
    locale === 'pt-BR' && count === 0 ? 'other' : new Intl.PluralRules(locale).select(count)
  return interpolate(forms[category] ?? forms.other, [count])
}

function supportedLocale(language: string) {
  try {
    return Intl.NumberFormat.supportedLocalesOf(language)[0] ?? locale
  } catch {
    return locale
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
  {
    locale: language = locale,
    timeZone = displayTimeZonePreference() || browserTimeZone(),
  }: { locale?: string; timeZone?: string } = {},
) {
  if (!value) return messages.common.unavailable
  // Older UTC payloads may omit an explicit offset.
  const utcWithoutOffset = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/
  const timestamp = new Date(utcWithoutOffset.test(value) ? value + 'Z' : value)
  return Number.isFinite(timestamp.getTime())
    ? dateFormatter(supportedLocale(language), timeZone).format(timestamp)
    : messages.common.unavailable
}

export function number(value: number, language: string = locale) {
  return Number.isFinite(value)
    ? new Intl.NumberFormat(supportedLocale(language)).format(value)
    : messages.common.unavailable
}

export function percent(value: number) {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 }).format(
    value / 100,
  )
}
