import '@testing-library/jest-dom/vitest'
import { beforeEach } from 'vitest'
import { saveLocale } from './i18n'

beforeEach(() => {
  saveLocale('pt-BR')
})
