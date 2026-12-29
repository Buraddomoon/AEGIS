import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronLeft, ChevronRight } from 'lucide-react'
import { translate, useLocale, type Locale } from './i18n'

type Field = HTMLSelectElement | HTMLInputElement

const GAP = 6
const MARGIN = 12
const CALENDAR_BUTTON = 48
const CALENDAR_WIDTH = 304

function consoleField(target: EventTarget | null): Field | null {
  if (!(target instanceof Element)) return null
  const field = target.closest<Field>('.app-shell :is(select, input[type="datetime-local"])')
  if (!field || field.matches(':disabled')) return null
  return field instanceof HTMLSelectElement && (field.multiple || field.size > 1) ? null : field
}

// React listens for native events, so the page keeps its own onChange handlers.
function commit(field: Field, value: string) {
  if (field.value === value) return
  const prototype =
    field instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, value)
  field.dispatchEvent(new Event('input', { bubbles: true }))
  field.dispatchEvent(new Event('change', { bubbles: true }))
}

/**
 * Draws the list and the calendar of native fields in the console's own glass.
 * The native field still owns the value, the label and the validation. Touch
 * keeps the system pickers, which are easier to use with a finger.
 */
export function FieldPopover() {
  const [field, setField] = useState<Field | null>(null)
  const current = useRef<Field | null>(null)
  const popover = useRef<HTMLDivElement>(null)
  const show = useCallback((next: Field | null) => {
    current.current = next
    setField(next)
  }, [])
  const close = useCallback(
    (refocus: boolean) => {
      const closing = current.current
      show(null)
      if (refocus) closing?.focus({ preventScroll: true })
    },
    [show],
  )

  useEffect(() => {
    let touch = false
    const toggle = (next: Field) => (current.current === next ? close(true) : show(next))
    const pointerDown = (event: PointerEvent) => {
      touch = event.pointerType === 'touch'
      const target = event.target as Node
      if (!current.current || popover.current?.contains(target)) return
      if (consoleField(target) !== current.current) close(false)
    }
    const mouseDown = (event: MouseEvent) => {
      const next = consoleField(event.target)
      if (touch || event.button !== 0 || !(next instanceof HTMLSelectElement)) return
      event.preventDefault()
      next.focus({ preventScroll: true })
      toggle(next)
    }
    const click = (event: MouseEvent) => {
      const next = consoleField(event.target)
      if (touch || event.target !== next || !(next instanceof HTMLInputElement)) return
      event.preventDefault()
      if (next.getBoundingClientRect().right - event.clientX <= CALENDAR_BUTTON) toggle(next)
      else if (current.current === next) close(false)
    }
    const keyDown = (event: KeyboardEvent) => {
      const next = consoleField(event.target)
      if (!next || event.ctrlKey || event.metaKey) return
      const arrow = event.key === 'ArrowDown' || event.key === 'ArrowUp'
      const opens =
        event.key === ' ' ||
        event.key === 'F4' ||
        (arrow && event.altKey) ||
        (next instanceof HTMLSelectElement && (arrow || event.key === 'Enter'))
      if (!opens) return
      event.preventDefault()
      show(next)
    }
    document.addEventListener('pointerdown', pointerDown, true)
    document.addEventListener('mousedown', mouseDown, true)
    document.addEventListener('click', click, true)
    document.addEventListener('keydown', keyDown, true)
    return () => {
      document.removeEventListener('pointerdown', pointerDown, true)
      document.removeEventListener('mousedown', mouseDown, true)
      document.removeEventListener('click', click, true)
      document.removeEventListener('keydown', keyDown, true)
    }
  }, [close, show])

  useEffect(() => {
    if (!field) return
    const leave = () => close(false)
    const scroll = (event: Event) => {
      if (!popover.current?.contains(event.target as Node)) close(false)
    }
    field.setAttribute('data-open', '')
    window.addEventListener('resize', leave)
    window.addEventListener('hashchange', leave)
    window.addEventListener('scroll', scroll, true)
    return () => {
      field.removeAttribute('data-open')
      window.removeEventListener('resize', leave)
      window.removeEventListener('hashchange', leave)
      window.removeEventListener('scroll', scroll, true)
    }
  }, [field, close])

  useLayoutEffect(() => {
    const element = popover.current
    if (!field || !element) return
    // The top layer keeps the popover above dialogs and outside their scrolling.
    element.showPopover?.()
    const bounds = field.getBoundingClientRect()
    const width =
      field instanceof HTMLSelectElement
        ? Math.min(Math.max(bounds.width, 176), innerWidth - 2 * MARGIN)
        : CALENDAR_WIDTH
    element.style.width = `${width}px`
    const below = innerHeight - bounds.bottom - GAP - MARGIN
    const above = bounds.top - GAP - MARGIN
    const wanted = Math.min(element.scrollHeight + 2, 420)
    const up = below < wanted && above > below
    const height = Math.min(wanted, Math.max(up ? above : below, 140))
    const top = up ? bounds.top - GAP - height : bounds.bottom + GAP
    const left = Math.min(Math.max(bounds.left, MARGIN), innerWidth - width - MARGIN)
    element.style.maxHeight = `${height}px`
    element.style.left = `${left}px`
    element.style.top = `${Math.max(MARGIN, Math.min(top, innerHeight - height - MARGIN))}px`
    element.dataset.side = up ? 'top' : 'bottom'
    element.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true })
    element.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' })
  }, [field])

  if (!field) return null
  const host = field.closest('dialog') ?? field.closest('.app-shell')
  if (!host) return null
  return createPortal(
    <div
      ref={popover}
      popover="manual"
      className="field-popover"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        close(true)
      }}
      onBlur={(event) => {
        const next = event.relatedTarget
        if (next && next !== field && !event.currentTarget.contains(next)) close(false)
      }}
    >
      {field instanceof HTMLSelectElement ? (
        <Options field={field} close={close} popover={popover} />
      ) : (
        <Calendar field={field} close={close} />
      )}
    </div>,
    host,
  )
}

function fieldName(field: Field) {
  const label = field.labels?.[0]
  const text = label && [...label.childNodes].find((node) => node.nodeType === Node.TEXT_NODE)
  return field.getAttribute('aria-label') ?? text?.textContent?.trim() ?? label?.textContent ?? ''
}

function Options({
  field,
  close,
  popover,
}: {
  field: HTMLSelectElement
  close: (refocus: boolean) => void
  popover: RefObject<HTMLDivElement | null>
}) {
  const [, refresh] = useState(0)
  // Pages may finish loading option names while the list is open.
  useEffect(() => {
    const observer = new MutationObserver(() => refresh((count) => count + 1))
    observer.observe(field, { childList: true, characterData: true, subtree: true })
    return () => observer.disconnect()
  }, [field])
  const options = [...field.options]
  const [active, setActive] = useState(Math.max(field.selectedIndex, 0))
  const typed = useRef({ text: '', at: 0 })
  const choose = (index: number) => {
    const option = options[index]
    if (!option || option.disabled) return
    commit(field, option.value)
    close(true)
  }
  const move = (index: number) => {
    setActive(index)
    popover.current?.querySelectorAll('[role="option"]')[index]?.scrollIntoView({
      block: 'nearest',
    })
  }
  const step = (from: number, by: number) => {
    for (let index = from + by; index >= 0 && index < options.length; index += by)
      if (!options[index].disabled) return move(index)
  }
  const search = (letter: string) => {
    const now = Date.now()
    const fresh = now - typed.current.at > 700
    typed.current = { text: (fresh ? '' : typed.current.text) + letter.toLowerCase(), at: now }
    const { text } = typed.current
    const start = text.length === 1 ? active + 1 : active
    for (let offset = 0; offset < options.length; offset++) {
      const index = (start + offset) % options.length
      if (!options[index].disabled && options[index].text.toLowerCase().startsWith(text))
        return move(index)
    }
  }
  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.key === 'Escape') return
    const typing = event.key === ' ' && Date.now() - typed.current.at < 700
    if (event.key === 'ArrowDown') step(active, 1)
    else if (event.key === 'ArrowUp') step(active, -1)
    else if (event.key === 'Home') step(-1, 1)
    else if (event.key === 'End') step(options.length, -1)
    else if (event.key === 'PageDown') step(Math.min(active + 8, options.length) - 1, 1)
    else if (event.key === 'PageUp') step(Math.max(active - 8, -1) + 1, -1)
    else if (event.key === 'Enter' || (event.key === ' ' && !typing)) choose(active)
    else if (event.key === 'Tab') close(true)
    else if (event.key.length === 1) search(event.key)
    else return
    if (event.key !== 'Tab') event.preventDefault()
  }
  return (
    <div
      role="listbox"
      tabIndex={-1}
      data-autofocus
      className="field-options"
      aria-label={fieldName(field)}
      aria-activedescendant={`field-option-${active}`}
      onKeyDown={onKeyDown}
    >
      {options.map((option, index) => (
        <div
          key={index}
          id={`field-option-${index}`}
          role="option"
          lang={option.lang || undefined}
          aria-selected={option.selected}
          aria-disabled={option.disabled || undefined}
          data-active={index === active ? '' : undefined}
          onPointerMove={() => !option.disabled && index !== active && setActive(index)}
          onClick={() => choose(index)}
        >
          <span>{option.text}</span>
          {option.selected && <Check size={15} aria-hidden="true" />}
        </div>
      ))}
    </div>
  )
}

const pad = (value: number, length = 2) => String(value).padStart(length, '0')
const dayKey = (day: Date) =>
  `${pad(day.getFullYear(), 4)}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
const shift = (day: Date, days: number) =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate() + days)
function shiftMonth(day: Date, months: number) {
  const last = new Date(day.getFullYear(), day.getMonth() + months + 1, 0)
  return new Date(last.getFullYear(), last.getMonth(), Math.min(day.getDate(), last.getDate()))
}
const weekStart: Record<Locale, number> = { en: 0, 'pt-BR': 0, 'zh-CN': 1, ru: 1 }

function Calendar({
  field,
  close,
}: {
  field: HTMLInputElement
  close: (refocus: boolean) => void
}) {
  const locale = useLocale()
  const [value, setValue] = useState(field.value)
  const [selected, time = '00:00:00'] = value ? value.split('T') : ['', undefined]
  const [hour, minute, second = '00'] = time.split(':')
  const [focused, setFocused] = useState(() =>
    selected ? new Date(`${selected}T00:00:00`) : new Date(),
  )
  const grid = useRef<HTMLDivElement>(null)
  const today = dayKey(new Date())
  const save = (day: string, clock = `${hour}:${minute}:${second}`) => {
    commit(field, `${day}T${clock}`)
    setValue(field.value)
  }
  const moved = useRef(false)
  const go = (day: Date) => {
    moved.current = true
    setFocused(day)
  }
  useLayoutEffect(() => {
    if (!moved.current) return
    moved.current = false
    grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true })
  }, [focused])
  const first = new Date(focused.getFullYear(), focused.getMonth(), 1)
  const start = shift(first, -((first.getDay() - weekStart[locale] + 7) % 7))
  const days = Array.from({ length: 42 }, (_, index) => shift(start, index))
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'narrow' })
  const full = new Intl.DateTimeFormat(locale, { dateStyle: 'full' })
  const month = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' })
  const onKeyDown = (event: ReactKeyboardEvent) => {
    const moves: Record<string, () => Date> = {
      ArrowLeft: () => shift(focused, -1),
      ArrowRight: () => shift(focused, 1),
      ArrowUp: () => shift(focused, -7),
      ArrowDown: () => shift(focused, 7),
      PageUp: () => shiftMonth(focused, -1),
      PageDown: () => shiftMonth(focused, 1),
    }
    if (!moves[event.key]) return
    event.preventDefault()
    go(moves[event.key]())
  }
  return (
    <div className="field-calendar" role="group" aria-label={fieldName(field)}>
      <header>
        <strong aria-live="polite">{month.format(focused)}</strong>
        <button
          type="button"
          className="icon-button"
          aria-label={translate('previousMonth')}
          onClick={() => setFocused(shiftMonth(focused, -1))}
        >
          <ChevronLeft size={17} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={translate('nextMonth')}
          onClick={() => setFocused(shiftMonth(focused, 1))}
        >
          <ChevronRight size={17} aria-hidden="true" />
        </button>
      </header>
      <div className="calendar-week" aria-hidden="true">
        {days.slice(0, 7).map((day) => (
          <span key={day.getDay()}>{weekday.format(day)}</span>
        ))}
      </div>
      <div className="calendar-days" ref={grid} onKeyDown={onKeyDown}>
        {days.map((day) => {
          const key = dayKey(day)
          const isFocused = key === dayKey(focused)
          return (
            <button
              key={key}
              type="button"
              tabIndex={isFocused ? 0 : -1}
              data-autofocus={isFocused ? '' : undefined}
              data-outside={day.getMonth() !== focused.getMonth() ? '' : undefined}
              aria-label={full.format(day)}
              aria-pressed={key === selected}
              aria-current={key === today ? 'date' : undefined}
              onClick={() => {
                go(day)
                save(key)
              }}
            >
              {day.getDate()}
            </button>
          )
        })}
      </div>
      <div className="calendar-time">
        <span>{translate('timeOfDay')}</span>
        <TimePart
          label={translate('hour')}
          value={hour}
          max={23}
          onChange={(next) => save(selected || dayKey(focused), `${next}:${minute}:${second}`)}
        />
        <b aria-hidden="true">:</b>
        <TimePart
          label={translate('minute')}
          value={minute}
          max={59}
          onChange={(next) => save(selected || dayKey(focused), `${hour}:${next}:${second}`)}
        />
      </div>
      <footer>
        {!field.required && (
          <button
            type="button"
            className="button quiet small"
            onClick={() => {
              commit(field, '')
              close(true)
            }}
          >
            {translate('clearDate')}
          </button>
        )}
        <button type="button" className="button primary small" onClick={() => close(true)}>
          {translate('done')}
        </button>
      </footer>
    </div>
  )
}

function TimePart({
  label,
  value,
  max,
  onChange,
}: {
  label: string
  value: string
  max: number
  onChange: (value: string) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const apply = () => {
    if (draft) onChange(pad(Math.min(Number(draft), max)))
    setDraft(null)
  }
  return (
    <input
      type="text"
      inputMode="numeric"
      maxLength={2}
      aria-label={label}
      value={draft ?? value}
      onFocus={(event) => event.target.select()}
      onChange={(event) => setDraft(event.target.value.replace(/\D/g, ''))}
      onBlur={apply}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          apply()
        }
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
        event.preventDefault()
        const by = event.key === 'ArrowUp' ? 1 : max
        setDraft(null)
        onChange(pad((Number(draft || value) + by) % (max + 1)))
      }}
    />
  )
}
