import { render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import LoginPlasma from './LoginPlasma'

const preference = (allowsMotion: boolean) =>
  vi.fn().mockReturnValue({
    matches: allowsMotion,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })

// Every WebGL call succeeds; the component only needs truthy handles.
const fakeContext = () =>
  new Proxy({} as Record<string | symbol, unknown>, {
    get: (target, key) => (target[key] ??= vi.fn(() => ({}))),
  }) as unknown as WebGLRenderingContext

const animate = (width: number) => {
  let callbacks: FrameRequestCallback[] = []
  vi.stubGlobal('matchMedia', preference(true))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
    callbacks.push(callback),
  )
  vi.stubGlobal('cancelAnimationFrame', () => (callbacks = []))
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(900)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeContext())
  let now = 1000
  return {
    pending: () => callbacks.length,
    frames(count: number, step: number) {
      for (let index = 0; index < count; index++) {
        now += step
        const due = callbacks
        callbacks = []
        for (const callback of due) callback(now)
      }
    },
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('login curve motion', () => {
  it('stays decorative and keeps the static curve without media queries', () => {
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
    const { container } = render(
      <div className="login-page">
        <LoginPlasma />
      </div>,
    )
    const canvas = container.querySelector('canvas.login-plasma')
    expect(canvas).toHaveAttribute('aria-hidden', 'true')
    expect(canvas).not.toHaveAttribute('data-running')
    expect(context).not.toHaveBeenCalled()
  })

  it('creates no drawing context when reduced motion is requested', () => {
    vi.stubGlobal('matchMedia', preference(false))
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
    const { container } = render(
      <div className="login-page">
        <LoginPlasma />
      </div>,
    )
    expect(context).not.toHaveBeenCalled()
    expect(container.querySelector('canvas')).not.toHaveAttribute('data-running')
  })

  it('falls back to the static curve when WebGL is unavailable', () => {
    vi.stubGlobal('matchMedia', preference(true))
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const frame = vi.spyOn(window, 'requestAnimationFrame')
    const { container } = render(
      <div className="login-page">
        <LoginPlasma />
      </div>,
    )
    expect(context).toHaveBeenCalledWith('webgl', expect.any(Object))
    expect(frame).not.toHaveBeenCalled()
    expect(container.querySelector('canvas')).not.toHaveAttribute('data-running')
  })

  it('keeps full resolution while frames stay fluid', () => {
    const clock = animate(1440)
    const { container } = render(
      <div className="login-page">
        <LoginPlasma />
      </div>,
    )
    clock.frames(300, 16.7)
    const canvas = container.querySelector('canvas')
    expect(canvas).toHaveAttribute('data-running')
    expect(canvas?.width).toBe(1440)
  })

  it('halves the canvas and then yields to the static curve on a slow device', () => {
    const clock = animate(1440)
    const { container } = render(
      <div className="login-page">
        <LoginPlasma />
      </div>,
    )
    const canvas = container.querySelector('canvas')
    clock.frames(40, 60)
    expect(canvas).toHaveAttribute('data-running')
    expect(canvas?.width).toBe(720)
    clock.frames(40, 60)
    expect(canvas).not.toHaveAttribute('data-running')
    expect(clock.pending()).toBe(0)
  })
})
