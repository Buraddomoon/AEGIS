import { useEffect, type RefObject } from 'react'

const START = 8

// A drag that ends over a link must not follow it. The listener outlives the
// effect because the state change arrives before the browser sends the click.
function ignoreNextClick() {
  const ignore = (event: MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
  }
  window.addEventListener('click', ignore, { capture: true, once: true })
  setTimeout(() => window.removeEventListener('click', ignore, true), 50)
}

/** Pulls the menu from the left edge, or pushes it back, following the pointer. */
export function useDrawerDrag(
  drawerRef: RefObject<HTMLElement | null>,
  edgeRef: RefObject<HTMLElement | null>,
  open: boolean,
  setOpen: (open: boolean) => void,
  enabled: boolean,
) {
  useEffect(() => {
    const drawer = drawerRef.current
    const source = open ? drawer : edgeRef.current
    if (!enabled || !drawer || !source) return
    let pointer: number | null = null
    let startX = 0
    let startY = 0
    let previousX = 0
    let previousTime = 0
    let speed = 0
    let dragging = false

    const travel = () => drawer.offsetWidth + drawer.offsetLeft
    const offset = (x: number) => {
      const moved = x - startX
      return Math.max(-travel(), Math.min(0, open ? moved : moved - travel()))
    }
    const reset = () => {
      pointer = null
      dragging = false
      drawer.removeAttribute('data-dragging')
      drawer.style.removeProperty('--drawer-offset')
    }
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || pointer !== null) return
      pointer = event.pointerId
      startX = previousX = event.clientX
      startY = event.clientY
      previousTime = event.timeStamp
      speed = 0
    }
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return
      const x = event.clientX - startX
      if (!dragging) {
        const y = Math.abs(event.clientY - startY)
        if (Math.abs(x) < START && y < START) return
        if (y > Math.abs(x) || (open ? x > 0 : x < 0)) return reset()
        dragging = true
        source.setPointerCapture?.(event.pointerId)
        drawer.setAttribute('data-dragging', '')
      }
      const elapsed = event.timeStamp - previousTime
      if (elapsed > 0) speed = (event.clientX - previousX) / elapsed
      previousX = event.clientX
      previousTime = event.timeStamp
      drawer.style.setProperty('--drawer-offset', `${offset(event.clientX)}px`)
    }
    const up = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return
      if (!dragging) return reset()
      const shown = 1 + offset(event.clientX) / travel()
      const next = Math.abs(speed) > 0.5 ? speed > 0 : shown > (open ? 0.75 : 0.3)
      ignoreNextClick()
      reset()
      setOpen(next)
    }
    const cancel = (event: PointerEvent) => {
      if (event.pointerId === pointer) reset()
    }
    const nativeDrag = (event: DragEvent) => event.preventDefault()

    source.addEventListener('pointerdown', down)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    source.addEventListener('dragstart', nativeDrag)
    return () => {
      reset()
      source.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      source.removeEventListener('dragstart', nativeDrag)
    }
  }, [drawerRef, edgeRef, open, setOpen, enabled])
}
