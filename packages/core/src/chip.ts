/**
 * How fast this device draws, measured: the first thing asked of a page, so that a first visit starts on a level that suits it. A
 * name says little (the browser may keep it to itself, and "GeForce" is a card of 2014 as well as this year's), so the graphics chip
 * draws a small piece of work like the island's, many small triangles and a good deal of arithmetic for each pixel, off the screen,
 * and is timed. It takes a few hundredths of a second on a fast chip and `BUDGET` at most, or little more, on a slow one.
 */

export interface Chip {
  /** The browser's name for the chip, or empty where it is kept secret. */
  name: string
  /** How fast it is: 1 is a good chip built into a processor (Radeon 780M), a graphics card 3 and more. Null: could not be told. */
  speed: number | null
}

/** One round of the work on the chip that counts as 1, ms (measured: docs/PERFORMANCE.md section 12). */
export const ROUND_MS = 0.115
/** A timing shorter than this says too little (the clock's steps, the way there and back), ms. */
const LONG_ENOUGH = 6
/** No new timing is begun after this long, ms. */
const BUDGET = 45
/** At least so many timings, however long: the first may hold the chip's waking up or its driver's start, seconds on a laptop with two chips. */
const LEAST = 3
/** As quick as this, ms a round, it is a graphics card, and need not be told more closely. */
const PLENTY = ROUND_MS / 2.5
const MOST_ROUNDS = 256
const SIZE = 512
/** Squares a side of the mesh: two small triangles each. */
const SQUARES = 160

const VERTEX = `#version 300 es
uniform float turn;
out vec3 at;
void main() {
  int square = gl_VertexID / 6, corner = gl_VertexID % 6;
  vec2 c = vec2(square % ${SQUARES}, square / ${SQUARES}) + vec2(corner == 1 || corner == 2 || corner == 4, corner == 2 || corner == 4 || corner == 5);
  vec2 p = c / ${SQUARES}.0 * 2.0 - 1.0;
  float h = sin(p.x * 9.0 + turn) * cos(p.y * 7.0 - turn);
  at = vec3(p, h);
  gl_Position = vec4(p, h * 0.1, 1.0);
}`
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 at;
out vec4 colour;
void main() {
  vec3 p = at * 3.0;
  float sum = 0.0;
  for (int i = 0; i < 12; i++) {
    p = abs(p) / max(dot(p, p), 0.05) - vec3(0.71, 0.53, 0.62);
    sum += exp(-abs(p.x + p.y * p.z));
  }
  colour = vec4(sum * 0.05, p.xy, 0.02);
}`

/**
 * Times `run(rounds)` with more rounds each time until it takes long enough to be told, then again for as long as there is time: the
 * quickest counts, as anything else the computer does only makes it slower, and a chip that slept wakes up meanwhile. Milliseconds a
 * round, or null where the clock does not say (some browsers round it to a tenth of a second).
 */
export function timeRounds(run: (rounds: number) => void, now: () => number): number | null {
  const began = now()
  let rounds = 1, best: number | null = null, timed = 0
  for (let n = 0; n < 40; n++) {
    const from = now()
    run(rounds)
    const took = now() - from
    if (took >= LONG_ENOUGH || (rounds >= MOST_ROUNDS && took > 0)) {
      best = Math.min(best ?? Infinity, took / rounds)
      timed++
    }
    if (timed >= LEAST && (now() - began >= BUDGET || best! <= PLENTY)) break
    if (took < LONG_ENOUGH) {
      if (rounds >= MOST_ROUNDS && took <= 0) return null
      rounds = Math.min(MOST_ROUNDS, rounds * (took < LONG_ENOUGH / 4 ? 4 : 2))
    }
  }
  return best
}

function measure(): Chip {
  const none: Chip = { name: '', speed: null }
  if (typeof document === 'undefined') return none
  // The same chip as the page's own canvas asks for.
  const gl = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance', antialias: false, depth: false })
  if (!gl) return none
  try {
    const names = gl.getExtension('WEBGL_debug_renderer_info')
    const name = String(gl.getParameter(names ? names.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '')
    const program = gl.createProgram()
    for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(kind)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return { name, speed: null }
    gl.useProgram(program)
    const target = gl.createRenderbuffer()
    gl.bindRenderbuffer(gl.RENDERBUFFER, target)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, SIZE, SIZE)
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer())
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, target)
    gl.viewport(0, 0, SIZE, SIZE)
    // Blended, so that no round can be left out as covered by the next.
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    const turn = gl.getUniformLocation(program, 'turn'), pixel = new Uint8Array(4)
    const run = (rounds: number) => {
      for (let i = 0; i < rounds; i++) {
        gl.uniform1f(turn, i)
        gl.drawArrays(gl.TRIANGLES, 0, SQUARES * SQUARES * 6)
      }
      // Reading a pixel waits until all of it is drawn.
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
    }
    // The first one makes the shader.
    run(1)
    const ms = timeRounds(run, () => performance.now())
    return { name, speed: ms === null || gl.isContextLost() ? null : ROUND_MS / ms }
  } finally {
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}

let known: Chip | null = null
/** This device's graphics chip, measured the first time it is asked for. */
export function graphicsChip(): Chip {
  try {
    if (known) return known
    performance.mark('chip')
    known = measure()
    performance.measure('chip', 'chip')
    return known
  } catch {
    return (known = { name: '', speed: null })
  }
}

/** Below this the canvas's own smoothing of edges costs more than it is worth: in the test drive a sharper picture is had for it. */
const SMOOTH_FROM = 0.12
/** The explorer's canvas for a chip of this speed: device pixels per CSS pixel, at least and at most, and whether edges are smoothed. */
export function canvasFor(speed: number | null): { dpr: [number, number]; gl: { antialias: boolean } } {
  const s = speed ?? 1
  return { dpr: s >= 0.2 ? [1, 2] : s >= 0.05 ? [1, 1.5] : [1, 1], gl: { antialias: s >= SMOOTH_FROM } }
}
