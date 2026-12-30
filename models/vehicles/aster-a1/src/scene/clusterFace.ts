import { CanvasTexture, SRGBColorSpace, type MeshStandardMaterial, type WebGLRenderer } from 'three'
import { replace } from './shaderPatch.ts'

/**
 * The instrument cluster's face (2026-12-23: the dials built as raised shapes in the model looked like a toy): a screen
 * under the cluster's glass, drawn here on a canvas and laid on the model's `ClusterFace` material as its glow. A
 * speedometer and a rev counter with fine graduations, numerals and a red zone, thin lit needles on dark hubs, the gear
 * and the speed in figures between them, fuel and coolant along the dials' feet, the time and the outside temperature
 * along the top (under the wheel's rim from the seat), the odometer along the bottom. The warning symbols are the
 * model's own (the Telltale material, lit one by one): the face leaves their places dark.
 *
 * It is live while driving: the needles follow the engine and the road speed, damped as real ones are, and the face is
 * drawn again at most 20 times a second (12 on a phone), only while the driver's seat or the corner window can see it.
 * With the key off it dims to an unlit screen. Everywhere else (the explorer, the bench views) it shows the car at rest,
 * key on.
 */

/** The glass's half width and height, m (blender/cockpit.py CLUSTER_HALF). */
export const GLASS = { w: 0.1, h: 0.036 }
/** The warning symbols' places on the glass, m, and their size (blender/cockpit.py TELLTALE_AT, TELLTALE_SIZE). */
export const TELLTALE_AT: Record<string, [number, number]> = {
  turn_l: [-0.027, 0.012], turn_r: [0.027, 0.012], dipped: [-0.021, -0.026], main: [-0.007, -0.026], fog: [0.007, -0.026],
  handbrake: [0.021, -0.026],
}
export const TELLTALE_SIZE = 0.0085
/**
 * The two dials: centre (m across and up the glass), radius (m), and their scales. A little below the middle: the
 * dashboard's hood over the glass hides its top edge.
 */
export const DIALS = {
  speed: { x: -0.066, y: -0.0025, r: 0.0305, max: 200, major: 20, mid: 10, minor: 5, red: Infinity },
  revs: { x: 0.066, y: -0.0025, r: 0.0305, max: 7, major: 1, mid: 0.5, minor: 0.25, red: 6 },
}
/** The needles sweep 270°, from lower left (zero) clockwise to lower right. */
const START = (225 * Math.PI) / 180
const SWEEP = (270 * Math.PI) / 180

export interface ClusterReading {
  /** Key on: the screen lit. */
  on: boolean
  /** Road speed, km/h. */
  speed: number
  rpm: number
  gear: string
  /** Fuel left, 0 to 1. */
  fuel: number
  /** Coolant leaving the engine, °C. */
  coolant: number
  /** Distance covered, km. */
  odometer: number
  /** Outside air, °C. */
  outside: number
}

/** The car at rest with the key on: what the face shows where nothing drives it. */
export const AT_REST: ClusterReading = { on: true, speed: 0, rpm: 0, gear: 'N', fuel: 0.74, coolant: 20, odometer: 12486, outside: 20 }
/** The same with the key out: the dials faint on a dark screen. A drive begins with it. */
export const KEY_OUT: ClusterReading = { ...AT_REST, on: false }

/** A needle's angle (radians, counter-clockwise from the right, y up) for a value on a dial reading 0 to `max`. */
export const needleAngle = (value: number, max: number) => START - SWEEP * Math.min(1, Math.max(0, value / max))

/** The canvas's drawing size: wide as the glass is (2.78 to 1). */
const WIDE = 1024
const HIGH = Math.round((WIDE * GLASS.h) / GLASS.w)
/** Glass metres to canvas pixels (in the 1024-wide drawing space). */
const px = (x: number) => ((x + GLASS.w) / (2 * GLASS.w)) * WIDE
const py = (y: number) => ((GLASS.h - y) / (2 * GLASS.h)) * HIGH
const PER_M = WIDE / (2 * GLASS.w)

const FONT = "'Segoe UI', 'Roboto', 'Helvetica Neue', Arial, sans-serif"
const WHITE = '#e9edf0'
const DIM = '#7d868e'
const RED = '#e0262e'
const NEEDLE = '#ff4b1f'

/** Coolant gauge's scale, °C: cold to hot. */
const COOL = { cold: 50, hot: 130 }

/** Draws the whole face for a reading (needle values as given: the caller damps them). */
export function drawCluster(c: CanvasRenderingContext2D, r: ClusterReading) {
  c.save()
  c.clearRect(0, 0, WIDE, HIGH)
  // The screen: near black, a little lighter in the middle, as an LCD's backlight leaks.
  const back = c.createRadialGradient(WIDE / 2, HIGH * 0.55, 20, WIDE / 2, HIGH * 0.55, WIDE * 0.6)
  back.addColorStop(0, '#0b0f14')
  back.addColorStop(1, '#030405')
  c.fillStyle = back
  c.fillRect(0, 0, WIDE, HIGH)
  // Unlit: the dials faintly, as printed behind the dark glass.
  c.globalAlpha = r.on ? 1 : 0.16
  dial(c, DIALS.speed, r.speed, (v) => String(v), 'km/h', r.on)
  dial(c, DIALS.revs, r.rpm / 1000, (v) => String(v), '×1000 r/min', r.on)
  feet(c, DIALS.speed, r.fuel, 'E', 'F', false)
  feet(c, DIALS.revs, (r.coolant - COOL.cold) / (COOL.hot - COOL.cold), 'C', 'H', true)
  if (r.on) middle(c, r)
  c.restore()
}

function dial(c: CanvasRenderingContext2D, d: typeof DIALS.speed, value: number, label: (v: number) => string, unit: string, on: boolean) {
  const cx = px(d.x)
  const cy = py(d.y)
  const R = d.r * PER_M
  // The face inside the dial, a shade lighter, and its bezel: a thin bright ring with a dark one inside.
  const face = c.createRadialGradient(cx, cy - R * 0.3, R * 0.1, cx, cy, R)
  face.addColorStop(0, '#11161c')
  face.addColorStop(1, '#06080b')
  c.fillStyle = face
  c.beginPath()
  c.arc(cx, cy, R, 0, Math.PI * 2)
  c.fill()
  const ring = c.createLinearGradient(cx, cy - R, cx, cy + R)
  ring.addColorStop(0, '#8d949b')
  ring.addColorStop(0.5, '#3b4046')
  ring.addColorStop(1, '#6a7178')
  c.strokeStyle = ring
  c.lineWidth = 2.5
  c.beginPath()
  c.arc(cx, cy, R - 1.5, 0, Math.PI * 2)
  c.stroke()
  // The red zone: a band outside the graduations.
  if (d.red < d.max) {
    c.strokeStyle = RED
    c.lineWidth = 7
    c.beginPath()
    c.arc(cx, cy, R - 10, -needleAngle(d.red, d.max), -needleAngle(d.max, d.max))
    c.stroke()
  }
  // The covered part of the scale, softly lit along its edge.
  if (on && value > 0) {
    c.strokeStyle = 'rgba(255, 92, 40, 0.55)'
    c.lineWidth = 2
    c.beginPath()
    c.arc(cx, cy, R - 16, -START, -needleAngle(value, d.max))
    c.stroke()
  }
  // Graduations.
  const count = Math.round(d.max / d.minor)
  c.lineCap = 'butt'
  for (let i = 0; i <= count; i++) {
    const v = i * d.minor
    const major = Math.abs(v / d.major - Math.round(v / d.major)) < 1e-6
    const mid = !major && Math.abs(v / d.mid - Math.round(v / d.mid)) < 1e-6
    const a = needleAngle(v, d.max)
    const outer = R - 15
    const inner = outer - (major ? 15 : mid ? 10 : 6)
    c.strokeStyle = v >= d.red ? RED : major ? WHITE : mid ? '#b9c0c6' : DIM
    c.lineWidth = major ? 3 : mid ? 2 : 1.3
    c.beginPath()
    c.moveTo(cx + Math.cos(a) * inner, cy - Math.sin(a) * inner)
    c.lineTo(cx + Math.cos(a) * outer, cy - Math.sin(a) * outer)
    c.stroke()
    if (major) {
      const t = R - 52
      c.fillStyle = v >= d.red ? RED : WHITE
      c.font = `600 ${d.max > 50 ? 21 : 25}px ${FONT}`
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText(label(Math.round(v)), cx + Math.cos(a) * t, cy - Math.sin(a) * t + 1)
    }
  }
  c.fillStyle = DIM
  c.font = `500 14px ${FONT}`
  c.textAlign = 'center'
  c.fillText(unit, cx, cy + R * 0.36)
  needle(c, cx, cy, R - 18, needleAngle(on ? value : 0, d.max), on)
}

function needle(c: CanvasRenderingContext2D, cx: number, cy: number, length: number, a: number, on: boolean) {
  const ux = Math.cos(a)
  const uy = -Math.sin(a)
  const nx = -uy
  const ny = ux
  c.save()
  if (on) {
    c.shadowColor = 'rgba(255, 70, 20, 0.85)'
    c.shadowBlur = 10
  }
  c.fillStyle = NEEDLE
  c.beginPath()
  const tail = 22
  c.moveTo(cx - ux * tail + nx * 3.2, cy - uy * tail + ny * 3.2)
  c.lineTo(cx + ux * length + nx * 0.9, cy + uy * length + ny * 0.9)
  c.lineTo(cx + ux * length - nx * 0.9, cy + uy * length - ny * 0.9)
  c.lineTo(cx - ux * tail - nx * 3.2, cy - uy * tail - ny * 3.2)
  c.closePath()
  c.fill()
  c.restore()
  // The hub: a dark cap with a fine bright edge.
  const hub = c.createRadialGradient(cx - 4, cy - 4, 1, cx, cy, 15)
  hub.addColorStop(0, '#3a4047')
  hub.addColorStop(1, '#0b0d10')
  c.fillStyle = hub
  c.beginPath()
  c.arc(cx, cy, 14, 0, Math.PI * 2)
  c.fill()
  c.strokeStyle = '#5d646b'
  c.lineWidth = 1.2
  c.stroke()
}

/** A segmented gauge along a dial's foot, between its scale's ends: fuel (left) or coolant (right, its top red). */
function feet(c: CanvasRenderingContext2D, d: typeof DIALS.speed, level: number, low: string, high: string, hotEnd: boolean) {
  const cx = px(d.x)
  const cy = py(d.y)
  const R = d.r * PER_M
  const n = 8
  const lit = Math.round(Math.min(1, Math.max(0, level)) * n)
  const r0 = R - 34
  const r1 = R - 22
  for (let i = 0; i < n; i++) {
    // From 250° round through the bottom to 290°, low end on the left.
    const a0 = ((250 + (i * 40) / n + 0.8) * Math.PI) / 180
    const a1 = ((250 + ((i + 1) * 40) / n - 0.8) * Math.PI) / 180
    const warm = hotEnd && i >= n - 2
    c.fillStyle = i < lit ? (warm ? RED : i === 0 && !hotEnd && lit <= 1 ? '#ffb000' : WHITE) : '#1c2228'
    c.beginPath()
    c.arc(cx, cy, r1, -a0, -a1, true)
    c.arc(cx, cy, r0, -a1, -a0, false)
    c.closePath()
    c.fill()
  }
  c.fillStyle = DIM
  c.font = `600 12px ${FONT}`
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  const at = (deg: number, r: number) => [cx + Math.cos((deg * Math.PI) / 180) * r, cy - Math.sin((deg * Math.PI) / 180) * r] as const
  c.fillText(low, ...at(244, r0 + 6))
  c.fillText(high, ...at(296, r0 + 6))
}

function middle(c: CanvasRenderingContext2D, r: ClusterReading) {
  const cx = px(0)
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  // The gear, in a fine rounded frame between the turn arrows.
  const gy = py(TELLTALE_AT.turn_l[1])
  c.strokeStyle = '#3c434a'
  c.lineWidth = 1.5
  roundRect(c, cx - 22, gy - 21, 44, 42, 7)
  c.stroke()
  c.fillStyle = r.gear === 'R' ? '#ffb000' : WHITE
  c.font = `600 32px ${FONT}`
  c.fillText(r.gear, cx, gy + 1)
  // The speed in figures.
  c.fillStyle = WHITE
  c.font = `300 62px ${FONT}`
  c.fillText(String(Math.round(Math.abs(r.speed))), cx, py(-0.004))
  c.fillStyle = DIM
  c.font = `500 14px ${FONT}`
  c.fillText('km/h', cx, py(-0.0145))
  // Along the top, under the rim from the seat: outside temperature and the time.
  c.font = `500 17px ${FONT}`
  c.fillStyle = '#aab2b9'
  c.fillText(`${Math.round(r.outside)}°C`, cx - 60, py(0.029))
  c.fillText('12:30', cx + 60, py(0.029))
  // Along the bottom: the odometer.
  c.font = `500 13px ${FONT}`
  c.fillStyle = DIM
  c.fillText(`${Math.floor(r.odometer).toLocaleString('en-GB').replace(/,/g, ' ')} km`, cx, py(-0.0335))
  // Hairlines setting the middle apart from the dials.
  c.strokeStyle = 'rgba(255, 255, 255, 0.07)'
  c.lineWidth = 1
  for (const x of [-0.034, 0.034]) {
    c.beginPath()
    c.moveTo(px(x), py(0.022))
    c.lineTo(px(x), py(-0.03))
    c.stroke()
  }
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath()
  c.moveTo(x + r, y)
  c.arcTo(x + w, y, x + w, y + h, r)
  c.arcTo(x + w, y + h, x, y + h, r)
  c.arcTo(x, y + h, x, y, r)
  c.arcTo(x, y, x + w, y, r)
  c.closePath()
}

export const small = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches

/** What `glowFromDrawing` changed on a material, to put back. */
export interface Undrawn {
  compile: MeshStandardMaterial['onBeforeCompile']
  key: MeshStandardMaterial['customProgramCacheKey']
  map: MeshStandardMaterial['emissiveMap']
}

/**
 * Makes a screen material's light the drawing's own (the instruments, the infotainment screen). The material keeps its glow
 * colour as built, dark as a screen switched off (the explorer puts it back from the model after every hover, and the
 * test drive's cheap copy reads it), and that colour only says how bright the drawing shines: as built 1, stronger for a
 * darker exposure (pose/cabin.ts), and the explorer's hover and drawing-style tints brighten it as they do any part (at
 * most 12 times: the night's boost).
 */
export function glowFromDrawing(material: MeshStandardMaterial, texture: CanvasTexture, key: string): Undrawn {
  const was = { compile: material.onBeforeCompile, key: material.customProgramCacheKey, map: material.emissiveMap }
  const e = material.emissive
  const asBuilt = Math.max(1e-4, (e.r + e.g + e.b) * material.emissiveIntensity)
  material.emissiveMap = texture
  material.onBeforeCompile = (shader) => {
    shader.uniforms.faceAsBuilt = { value: asBuilt }
    shader.fragmentShader = replace(shader.fragmentShader, '#include <emissivemap_fragment>', `#ifdef USE_EMISSIVEMAP
totalEmissiveRadiance = texture2D( emissiveMap, vEmissiveMapUv ).rgb * min( 12.0, ( emissive.r + emissive.g + emissive.b ) / faceAsBuilt );
#endif`).replace('#include <common>', '#include <common>\nuniform float faceAsBuilt;')
  }
  material.customProgramCacheKey = () => key
  material.needsUpdate = true
  return was
}

/** Puts back what `glowFromDrawing` changed. */
export function undoGlow(material: MeshStandardMaterial, was: Undrawn) {
  material.emissiveMap = was.map
  material.onBeforeCompile = was.compile
  material.customProgramCacheKey = was.key
  material.needsUpdate = true
}

/** The face on one model's ClusterFace material: its canvas, and the needles as last drawn. */
export class ClusterFace {
  private readonly canvas = document.createElement('canvas')
  private readonly c: CanvasRenderingContext2D
  readonly texture: CanvasTexture
  private readonly was: Undrawn
  /** What is drawn now, needles damped towards the reading. */
  private readonly shown: ClusterReading = { ...AT_REST }
  /** When the face was last drawn, and last stepped (s). */
  private last = -Infinity
  private stepped = -Infinity
  private lastText = ''

  private readonly material: MeshStandardMaterial

  constructor(material: MeshStandardMaterial, renderer: WebGLRenderer) {
    this.material = material
    const scale = small ? 0.75 : 1
    this.canvas.width = Math.round(WIDE * scale)
    this.canvas.height = Math.round(HIGH * scale)
    this.c = this.canvas.getContext('2d')!
    this.c.scale(scale, scale)
    this.texture = new CanvasTexture(this.canvas)
    this.texture.colorSpace = SRGBColorSpace
    // As glTF's textures: the model's texture coordinates count down from the top.
    this.texture.flipY = false
    this.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    this.was = glowFromDrawing(material, this.texture, 'aster-cluster-face')
    this.draw()
  }

  /**
   * A reading at time `now` (s): the needles move towards it (a quarter-second lag on the revs, a little more on the
   * speed), and the face is drawn again if it is due and anything shows a change.
   */
  show(r: ClusterReading, now: number, force = false) {
    const dt = Math.min(0.25, Math.max(0, now - this.stepped))
    this.stepped = now
    const s = this.shown
    const ease = (k: number) => (force ? 1 : 1 - Math.exp(-dt * k))
    s.rpm += (r.rpm - s.rpm) * ease(14)
    s.speed += (r.speed - s.speed) * ease(10)
    s.on = r.on
    s.gear = r.gear
    s.fuel = r.fuel
    s.coolant = r.coolant
    s.odometer = r.odometer
    s.outside = r.outside
    const text = `${s.on}|${s.gear}|${Math.round(s.speed * 4)}|${Math.round(s.rpm / 25)}|${Math.round(s.fuel * 8)}|${Math.round(s.coolant)}|${Math.floor(s.odometer)}`
    if (!force && (now - this.last < (small ? 1 / 12 : 1 / 20) || text === this.lastText)) return
    this.last = now
    this.lastText = text
    this.draw()
  }

  private draw() {
    drawCluster(this.c, this.shown)
    this.texture.needsUpdate = true
  }

  dispose() {
    undoGlow(this.material, this.was)
    this.texture.dispose()
  }
}

/** The faces now on a model (one per car shown): the test drive keeps them live. */
export const clusterFaces = new Set<ClusterFace>()

/** Shows a reading on every face (the test drive, each frame it can be seen). */
export function showCluster(r: ClusterReading, now: number, force = false) {
  for (const face of clusterFaces) face.show(r, now, force)
}
