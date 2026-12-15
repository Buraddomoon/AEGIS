import { afterEach, describe, expect, it, vi } from 'vitest'
import { date, displayTimeZonePreference, number, saveDisplayTimeZone, statusLabel } from './i18n'

const instant = '2026-12-04T01:15:00Z'

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('formatos da interface', () => {
  it('converte o mesmo instante em dois fusos, inclusive na mudança de dia', () => {
    expect(date(instant, { timeZone: 'UTC' })).toBe('04/12/2026, 01:15')
    expect(date(instant, { timeZone: 'America/Sao_Paulo' })).toBe('03/12/2026, 22:15')
    expect(date('2026-12-03T22:15:00-03:00', { timeZone: 'UTC' })).toBe(
      date(instant, { timeZone: 'UTC' }),
    )
    expect(date('2026-12-04T01:15:00', { timeZone: 'America/Sao_Paulo' })).toBe(
      date(instant, { timeZone: 'America/Sao_Paulo' }),
    )
  })

  it('formata datas e números em outra localidade e usa pt-BR como fallback', () => {
    expect(date(instant, { timeZone: 'UTC', locale: 'en-US' })).toContain('12/4/26')
    expect(number(12345.67)).toBe('12.345,67')
    expect(number(12345.67, 'en-US')).toBe('12,345.67')
    expect(number(12345.67, 'und-XX')).toBe('12.345,67')
    expect(date(instant, { timeZone: 'Invalid/Zone', locale: 'invalid_locale' })).toBe(
      date(instant, { timeZone: 'UTC' }),
    )
    expect([date(null), date('inválida'), number(NaN)]).toEqual(['—', '—', '—'])
  })

  it('guarda somente um fuso reconhecido e recupera o padrão do navegador', () => {
    expect(displayTimeZonePreference()).toBe('')
    expect(saveDisplayTimeZone('America/Sao_Paulo')).toBe(true)
    expect(displayTimeZonePreference()).toBe('America/Sao_Paulo')
    expect(date(instant)).toBe('03/12/2026, 22:15')
    expect(saveDisplayTimeZone('Invalid/Zone')).toBe(false)
    expect(displayTimeZonePreference()).toBe('America/Sao_Paulo')
    expect(saveDisplayTimeZone('')).toBe(true)
    expect(displayTimeZonePreference()).toBe('')
  })

  it('mantém fallback quando o armazenamento do navegador está bloqueado', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage unavailable')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage unavailable')
    })
    expect(displayTimeZonePreference()).toBe('')
    expect(saveDisplayTimeZone('UTC')).toBe(false)
  })

  it('preserva códigos desconhecidos e distingue observação de detecção', () => {
    expect(statusLabel('OBSERVED_NOT_ALERTED')).toBe('Observado sem alerta')
    expect(statusLabel('DETECTED')).toBe('Detectado')
    expect(statusLabel('NEW_STATUS')).toBe('NEW_STATUS')
    expect(statusLabel('constructor')).toBe('constructor')
  })
})
