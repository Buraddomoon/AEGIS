import { useRef, useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useDrawerDrag } from './useDrawerDrag'

function Drawer({ initial = false, onLink = () => {} }) {
  const [open, setOpen] = useState(initial)
  const drawer = useRef<HTMLElement>(null)
  const edge = useRef<HTMLDivElement>(null)
  useDrawerDrag(drawer, edge, open, setOpen, true)
  return (
    <>
      <div ref={edge} data-testid="edge" />
      <aside ref={drawer} data-testid="drawer" data-open={open}>
        <button onClick={onLink}>Page</button>
      </aside>
    </>
  )
}
function setup(props = {}) {
  render(<Drawer {...props} />)
  const drawer = screen.getByTestId('drawer')
  Object.defineProperty(drawer, 'offsetWidth', { value: 300 })
  return drawer
}
function pointer(target: Element | Window, type: string, x: number, y: number, time: number) {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 })
  Object.defineProperties(event, { pointerId: { value: 1 }, timeStamp: { value: time } })
  fireEvent(target, event)
}

afterEach(cleanup)

describe('console menu drag', () => {
  it('follows the pointer from the edge and opens past the threshold', () => {
    const drawer = setup()
    pointer(screen.getByTestId('edge'), 'pointerdown', 4, 200, 0)
    pointer(window, 'pointermove', 104, 202, 1000)
    expect(drawer.style.getPropertyValue('--drawer-offset')).toBe('-200px')
    pointer(window, 'pointermove', 204, 202, 2000)
    pointer(window, 'pointerup', 204, 202, 2000)
    expect(drawer.dataset.open).toBe('true')
    expect(drawer).not.toHaveAttribute('data-dragging')
  })

  it('returns to the edge after a short slow pull', () => {
    const drawer = setup()
    pointer(screen.getByTestId('edge'), 'pointerdown', 4, 200, 0)
    pointer(window, 'pointermove', 44, 200, 1000)
    pointer(window, 'pointerup', 44, 200, 1000)
    expect(drawer.dataset.open).toBe('false')
  })

  it('closes when pushed back without following the link under the pointer', () => {
    const onLink = vi.fn()
    const drawer = setup({ initial: true, onLink })
    const link = screen.getByRole('button')
    pointer(link, 'pointerdown', 250, 200, 0)
    pointer(window, 'pointermove', 100, 200, 1000)
    pointer(window, 'pointerup', 100, 200, 1000)
    pointer(link, 'click', 100, 200, 1001)
    expect(drawer.dataset.open).toBe('false')
    expect(onLink).not.toHaveBeenCalled()
  })

  it('leaves vertical scrolling and plain clicks alone', () => {
    const onLink = vi.fn()
    const drawer = setup({ initial: true, onLink })
    const link = screen.getByRole('button')
    pointer(link, 'pointerdown', 250, 200, 0)
    pointer(window, 'pointermove', 240, 260, 500)
    pointer(window, 'pointermove', 100, 260, 900)
    pointer(window, 'pointerup', 100, 260, 900)
    pointer(link, 'click', 250, 200, 2000)
    expect(drawer.dataset.open).toBe('true')
    expect(onLink).toHaveBeenCalledOnce()
  })
})
