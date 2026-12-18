import { useEffect, useRef } from 'react'

// The three ellipses mirror `.login-page::before` in effects.css: radius and center as fractions
// of the page, color stops along the ray and the Frost opacity of each band. The shader adds one
// wave profile that travels along the arc at a constant speed to the ray position of all three
// bands, so the curve flows as one body while its colour, thickness and resting geometry stay the
// same. Without WebGL or with reduced motion the CSS curve is shown.
const vertexSource = `
attribute vec2 position;
void main() {
  gl_Position = vec4(position, 0.0, 1.0);
}
`
const fragmentSource = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 viewport;
uniform vec2 page;
uniform float time;
uniform float amount;
uniform vec3 frost;

// A fundamental and its harmonic share one phase speed, so the profile keeps its shape while it
// moves; the amplitude breathes slowly around its mean.
float ripple(vec2 point) {
  vec2 ray = (point - vec2(0.23, 1.05) * page) / (vec2(1.03, 0.64) * page);
  float phase = 3.2 * (atan(ray.y, ray.x) - 0.34 * time);
  float breath = 0.88 + 0.12 * sin(0.4 * time);
  return breath * (0.012 * sin(phase) + 0.0028 * sin(2.0 * phase + 1.1));
}

float band(vec2 point, vec2 radius, vec2 center, vec3 stops, float alpha, float wave) {
  vec2 ray = (point - center * page) / (radius * page);
  float position = length(ray) + wave;
  float rise = clamp((position - stops.x) / (stops.y - stops.x), 0.0, 1.0);
  float fall = clamp((stops.z - position) / (stops.z - stops.y), 0.0, 1.0);
  return alpha * min(rise, fall);
}

// Pixels clearly outside every band skip the wave; the ripple never exceeds 0.015.
bool near(vec2 point, vec2 radius, vec2 center, vec2 range) {
  float position = length((point - center * page) / (radius * page));
  return position > range.x - 0.02 && position < range.y + 0.02;
}

void main() {
  vec2 point = vec2(gl_FragCoord.x, viewport.y - gl_FragCoord.y) * page / viewport;
  if (!near(point, vec2(1.0, 0.66), vec2(0.24, 1.07), vec2(0.73, 0.89))
    && !near(point, vec2(1.03, 0.64), vec2(0.23, 1.05), vec2(0.75, 0.77))
    && !near(point, vec2(0.96, 0.63), vec2(0.3, 1.09), vec2(0.7, 0.87))) {
    gl_FragColor = vec4(0.0);
    return;
  }
  float wave = amount * ripple(point);
  float glow = band(point, vec2(1.0, 0.66), vec2(0.24, 1.07), vec3(0.73, 0.78, 0.89), 0.23, wave);
  float line = band(point, vec2(1.03, 0.64), vec2(0.23, 1.05), vec3(0.75, 0.76, 0.77), 0.23, wave);
  float haze = band(point, vec2(0.96, 0.63), vec2(0.3, 1.09), vec3(0.7, 0.74, 0.87), 0.11, wave);
  float alpha = 1.0 - (1.0 - glow) * (1.0 - line) * (1.0 - haze);
  gl_FragColor = vec4(frost * alpha, alpha);
}
`
const rampSeconds = 2.4
const frameInterval = 15
// Below ~25 frames per second the canvas halves its resolution, then yields to the CSS curve.
const slowFrame = 40
const warmUp = 600

function compile(gl: WebGLRenderingContext) {
  const program = gl.createProgram()
  const shaders = [
    [gl.VERTEX_SHADER, vertexSource],
    [gl.FRAGMENT_SHADER, fragmentSource],
  ] as const
  if (!program) return null
  for (const [type, source] of shaders) {
    const shader = gl.createShader(type)
    if (!shader) return null
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return null
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null
}

function frostColor() {
  const value = getComputedStyle(document.documentElement).getPropertyValue('--frost').trim()
  const hex = /^#([0-9a-f]{6})$/i.exec(value)?.[1] ?? '789bc8'
  return [0, 2, 4].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)
}

export default function LoginPlasma() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const surface = canvas?.parentElement
    if (!canvas || !surface || typeof window.matchMedia !== 'function') return
    const motion = window.matchMedia('(prefers-reduced-motion: no-preference)')
    let gl: WebGLRenderingContext | null = null
    let uniforms: Record<'viewport' | 'page' | 'time' | 'amount', WebGLUniformLocation | null>
    let failed = false
    let frame = 0
    let last = 0
    let drawn = 0
    let elapsed = 0
    let width = 0
    let height = 0
    let quality = 1
    let begun = 0
    let windowStart = 0
    let samples: number[] = []

    const setup = () => {
      if (failed) return false
      if (gl) return true
      try {
        gl = canvas.getContext('webgl', {
          alpha: true,
          premultipliedAlpha: true,
          antialias: false,
          depth: false,
          stencil: false,
          powerPreference: 'low-power',
        })
      } catch {
        gl = null
      }
      const program = gl && compile(gl)
      if (!gl || !program) {
        failed = true
        gl = null
        return false
      }
      gl.useProgram(program)
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
      const position = gl.getAttribLocation(program, 'position')
      gl.enableVertexAttribArray(position)
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
      gl.uniform3fv(gl.getUniformLocation(program, 'frost'), frostColor())
      uniforms = {
        viewport: gl.getUniformLocation(program, 'viewport'),
        page: gl.getUniformLocation(program, 'page'),
        time: gl.getUniformLocation(program, 'time'),
        amount: gl.getUniformLocation(program, 'amount'),
      }
      return true
    }
    const resize = () => {
      width = surface.clientWidth
      height = surface.clientHeight
      const scale = Math.min(window.devicePixelRatio || 1, 2) * quality
      canvas.width = Math.max(1, Math.round(width * scale))
      canvas.height = Math.max(1, Math.round(height * scale))
      if (frame) paint()
    }
    const paint = () => {
      if (!gl) return
      const seconds = elapsed / 1000
      const ramp = Math.min(seconds / rampSeconds, 1)
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(uniforms.viewport, canvas.width, canvas.height)
      gl.uniform2f(uniforms.page, width, height)
      gl.uniform1f(uniforms.time, seconds)
      gl.uniform1f(uniforms.amount, ramp * ramp * (3 - 2 * ramp))
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      if (!canvas.hasAttribute('data-running')) canvas.setAttribute('data-running', '')
    }
    // A device that cannot keep the page fluid loses detail first and then the motion.
    const watch = (now: number, step: number) => {
      if (now - begun < warmUp) return
      if (!windowStart) windowStart = now
      samples.push(step)
      if (samples.length < 30 && (samples.length < 2 || now - windowStart < 1500)) return
      const median = samples.sort((a, b) => a - b)[samples.length >> 1]
      samples = []
      windowStart = 0
      if (median <= slowFrame) return
      if (quality > 0.5) {
        quality = 0.5
        resize()
        return
      }
      failed = true
      stop()
    }
    // Time advances by at most 50 ms per frame, so a hidden tab resumes without a jump.
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)
      const step = last ? now - last : 0
      elapsed += Math.min(step, 50)
      last = now
      if (!begun) begun = now
      if (step) watch(now, step)
      if (!frame || (drawn && now - drawn < frameInterval)) return
      drawn = now
      paint()
    }
    const start = () => {
      if (frame || !setup()) return
      elapsed = 0
      last = 0
      drawn = 0
      begun = 0
      windowStart = 0
      samples = []
      resize()
      frame = requestAnimationFrame(tick)
    }
    const stop = () => {
      cancelAnimationFrame(frame)
      frame = 0
      canvas.removeAttribute('data-running')
    }
    const sync = () => (motion.matches ? start() : stop())
    const lost = (event: Event) => {
      event.preventDefault()
      stop()
      failed = true
      gl = null
    }
    const observer = new ResizeObserver(resize)
    observer.observe(surface)
    motion.addEventListener('change', sync)
    canvas.addEventListener('webglcontextlost', lost)
    sync()
    return () => {
      stop()
      observer.disconnect()
      motion.removeEventListener('change', sync)
      canvas.removeEventListener('webglcontextlost', lost)
      ;(gl as WebGLRenderingContext | null)?.getExtension('WEBGL_lose_context')?.loseContext()
    }
  }, [])
  return <canvas ref={ref} className="login-plasma" aria-hidden="true" />
}
