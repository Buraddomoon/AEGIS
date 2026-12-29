import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FieldPopover } from './FieldPopover'

function Form({ onSubmit = () => {} }: { onSubmit?: () => void }) {
  const [lab, setLab] = useState('')
  const [start, setStart] = useState('2026-12-29T14:36:37')
  return (
    <div className="app-shell">
      <form onSubmit={onSubmit}>
        <label>
          Laboratório
          <select value={lab} onChange={(event) => setLab(event.target.value)}>
            <option value="">Selecione</option>
            <option value="blocked" disabled>
              Revogado
            </option>
            <option value="demo">Demo Lab</option>
            <option value="linux">Linux Lab</option>
          </select>
        </label>
        <label>
          Início
          <input
            type="datetime-local"
            step="1"
            value={start}
            onChange={(event) => setStart(event.target.value)}
          />
        </label>
      </form>
      <output>{`${lab}|${start}`}</output>
      <FieldPopover />
    </div>
  )
}
const state = () => screen.getByRole('status').textContent
const select = () => screen.getByLabelText<HTMLSelectElement>('Laboratório', { selector: 'select' })
const openCalendar = () =>
  fireEvent.click(screen.getByLabelText('Início', { selector: 'input' }), { clientX: 0 })

// jsdom hides [popover] elements but cannot show them, and it does not scroll.
beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = () => {}
  HTMLElement.prototype.showPopover = function () {
    this.removeAttribute('popover')
  }
})
afterEach(() => {
  cleanup()
  Reflect.deleteProperty(HTMLElement.prototype, 'showPopover')
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
})

describe('glass list and calendar over native fields', () => {
  it('chooses an option with the pointer and returns focus to the field', async () => {
    const user = userEvent.setup()
    render(<Form />)
    await user.click(select())
    const list = screen.getByRole('listbox', { name: 'Laboratório' })
    expect(list).toHaveFocus()
    await user.click(within(list).getByRole('option', { name: 'Revogado' }))
    expect(state()).toMatch(/^\|/)
    await user.click(within(list).getByRole('option', { name: 'Demo Lab' }))
    expect(state()).toMatch(/^demo\|/)
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(select()).toHaveFocus()
  })

  it('works from the keyboard, skips disabled options and finds by typing', async () => {
    const submit = vi.fn()
    const user = userEvent.setup()
    render(<Form onSubmit={submit} />)
    select().focus()
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}')
    expect(state()).toMatch(/^demo\|/)
    await user.keyboard('{Enter}li{Enter}')
    expect(state()).toMatch(/^linux\|/)
    await user.keyboard(' {Home}{Escape}')
    expect(state()).toMatch(/^linux\|/)
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(submit).not.toHaveBeenCalled()
  })

  it('leaves touch to the system picker', () => {
    render(<Form />)
    const touch = new MouseEvent('pointerdown', { bubbles: true })
    Object.defineProperty(touch, 'pointerType', { value: 'touch' })
    act(() => void select().dispatchEvent(touch))
    expect(fireEvent.mouseDown(select())).toBe(true)
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('updates the list when the page changes the options', async () => {
    const user = userEvent.setup()
    render(<Form />)
    await user.click(select())
    await act(async () => {
      select().options[2].textContent = 'Demo Lab · v2'
    })
    const list = screen.getByRole('listbox', { name: 'Laboratório' })
    expect(within(list).getByRole('option', { name: 'Demo Lab · v2' })).toBeVisible()
  })

  it('picks a day with the arrows, keeps the seconds and edits the time', async () => {
    const user = userEvent.setup()
    render(<Form />)
    openCalendar()
    expect(screen.getByRole('button', { name: /29 de dezembro de 2026/ })).toHaveFocus()
    await user.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}{Enter}')
    expect(state()).toBe('|2027-01-01T14:36:37')
    const hour = screen.getByLabelText('Hora')
    await user.clear(hour)
    await user.type(hour, '7{Enter}')
    expect(state()).toBe('|2027-01-01T07:36:37')
    await user.click(screen.getByLabelText('Minuto'))
    await user.keyboard('99{Tab}')
    expect(state()).toBe('|2027-01-01T07:59:37')
    await user.click(screen.getByRole('button', { name: 'Pronto' }))
    expect(screen.queryByRole('group')).toBeNull()
  })

  it('keeps the last day of shorter months and clears an optional date', async () => {
    const user = userEvent.setup()
    render(<Form />)
    openCalendar()
    await user.keyboard('{PageDown}{PageDown}{Enter}')
    expect(state()).toBe('|2027-02-28T14:36:37')
    await user.click(screen.getByRole('button', { name: 'Limpar' }))
    expect(state()).toBe('|')
  })
})
