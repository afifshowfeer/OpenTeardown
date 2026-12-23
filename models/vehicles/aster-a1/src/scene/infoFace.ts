import { CanvasTexture, SRGBColorSpace, type MeshStandardMaterial, type WebGLRenderer } from 'three'
import { AT_REST, glowFromDrawing, small, undoGlow, type ClusterReading, type Undrawn } from './clusterFace.ts'

/**
 * The infotainment screen's face (CAR_REVAMP.md phase 11: the tiles built as raised shapes in the model looked like a toy):
 * an 11-inch touch screen under glass, drawn here on a canvas and laid on the model's `InfoFace` material as its glow, as
 * the instruments are (clusterFace.ts). A moving map with the route and the next turn fills most of it; beside it what is
 * playing and the trip (range from the fuel left, the outside air); a status line along the top and a row of soft keys
 * along the foot.
 *
 * It is live while driving: the map runs under the car with the distance covered, the turn's distance counts down and the
 * range follows the fuel gauge. It is drawn again at most 10 times a second (6 on a phone), only while the driver's seat
 * or the corner window can see it and something shows a change. With the key off it goes dark. Everywhere else it shows
 * the car at rest, key on.
 */

/** The glass's half width and height, m (blender/cockpit.py INFO_HALF). */
export const INFO_GLASS = { w: 0.1215, h: 0.0745 }

/** The canvas's drawing size: as wide as the glass is to its height. */
const WIDE = 1024
const HIGH = Math.round((WIDE * INFO_GLASS.h) / INFO_GLASS.w)

const FONT = "'Segoe UI', 'Roboto', 'Helvetica Neue', Arial, sans-serif"
const WHITE = '#eef2f5'
const SOFT = '#a9b3bc'
const DIM = '#6c7781'
const BLUE = '#3d9bff'
const CARD = '#121820'

/** The map's scale: pixels a metre (about 1:1500 on the glass). */
const PX_PER_M = 0.62
/** A turn comes every so often along the route, m; the streets cross the road this far apart. */
const TURN_EVERY = 900
const BLOCK = 140
const STREETS = ['Harbour Road', 'Ridge Lane', 'Old Mill Road', 'Coast Road', 'Pine Avenue', 'Quarry Lane']

/** Where the route stands at a distance covered (m): the next turn, which way, and onto which street. */
export function nextTurn(odometerKm: number) {
  const m = odometerKm * 1000
  const k = Math.floor(m / TURN_EVERY)
  return { left: TURN_EVERY - (m - k * TURN_EVERY), right: k % 2 === 0, street: STREETS[k % STREETS.length] }
}

/** The range left, km: the tank (42 l) at the car's average consumption (6.1 l/100 km). */
export const rangeKm = (fuel: number) => Math.max(0, Math.round((fuel * 42) / 0.061))

/** A distance as the turn card says it: metres to the nearest 10 below a kilometre, then tenths of a kilometre. */
export function sayDistance(m: number) {
  return m < 1000 ? `${Math.max(0, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`
}

/** Draws the whole screen for a reading. `now` (s) moves the song along. */
export function drawInfo(c: CanvasRenderingContext2D, r: ClusterReading, now: number) {
  c.save()
  c.fillStyle = '#020304'
  c.fillRect(0, 0, WIDE, HIGH)
  if (r.on) {
    statusLine(c, r)
    map(c, r)
    media(c, now)
    trip(c, r)
    dock(c)
  }
  c.restore()
}

function statusLine(c: CanvasRenderingContext2D, r: ClusterReading) {
  c.fillStyle = WHITE
  c.font = `600 22px ${FONT}`
  c.textBaseline = 'middle'
  c.textAlign = 'left'
  c.fillText('12:30', 24, 24)
  c.textAlign = 'right'
  c.fillStyle = SOFT
  c.font = `500 19px ${FONT}`
  c.fillText(`${Math.round(r.outside)}°C`, WIDE - 120, 24)
  // Signal bars and a connected phone.
  for (let i = 0; i < 4; i++) {
    c.fillStyle = i < 3 ? SOFT : '#3a434c'
    c.fillRect(WIDE - 96 + i * 8, 32 - 6 - i * 4, 5, 6 + i * 4)
  }
  c.strokeStyle = SOFT
  c.lineWidth = 2
  roundRect(c, WIDE - 52, 13, 14, 22, 3)
  c.stroke()
  c.fillStyle = SOFT
  c.fillRect(WIDE - 47, 30, 4, 2)
}

/** The map card: streets on a dark ground, the route in blue to the next turn, the car's arrow, the turn and arrival cards. */
function map(c: CanvasRenderingContext2D, r: ClusterReading) {
  const x0 = 16
  const y0 = 50
  const w = 656
  const h = 492
  c.save()
  roundRect(c, x0, y0, w, h, 16)
  c.clip()
  c.fillStyle = '#0d1218'
  c.fillRect(x0, y0, w, h)
  const carX = x0 + w * 0.5
  const carY = y0 + h * 0.74
  const m = r.odometer * 1000
  // The ground: blocks of town between the streets, a park and the sea to the left, all running down past the car.
  const shift = (m * PX_PER_M) % (BLOCK * 2)
  for (let row = -1; row < h / BLOCK + 2; row++) {
    const y = y0 + row * BLOCK + shift - BLOCK * 2
    const index = Math.floor((m * PX_PER_M) / BLOCK) - row
    for (let col = -3; col <= 3; col++) {
      if (col === 0) continue
      const x = carX + col * 120 - 60
      const kind = hash(index * 7 + col * 13)
      c.fillStyle = col <= -2 ? '#0b1a29' : kind < 0.18 ? '#11221a' : '#151c24'
      roundRect(c, x + 7, y + 7, 106, BLOCK - 14, 6)
      c.fill()
      // Buildings in the blocks, a few each.
      if (col > -2 && kind >= 0.18) {
        c.fillStyle = '#1b232d'
        for (let k = 0; k < 3; k++) {
          const bx = x + 14 + hash(index * 3 + col * 5 + k) * 52
          const by = y + 14 + k * 38
          c.fillRect(bx, by, 26 + hash(index + k * 11 + col) * 20, 24)
        }
      }
    }
  }
  // Streets: the road the car is on, two beside it, and the cross streets.
  c.lineCap = 'round'
  for (const col of [-2, -1, 1, 2]) {
    c.strokeStyle = '#26303a'
    c.lineWidth = 9
    line(c, carX + col * 120, y0, carX + col * 120, y0 + h)
  }
  for (let row = -1; row < h / BLOCK + 2; row++) {
    const y = y0 + row * BLOCK + shift - BLOCK * 2
    c.strokeStyle = '#26303a'
    c.lineWidth = 9
    line(c, x0 - 10, y, x0 + w + 10, y)
  }
  c.strokeStyle = '#38434f'
  c.lineWidth = 16
  line(c, carX, y0, carX, y0 + h)
  // The route: up the road to the next turn, then along the street it turns into.
  const turn = nextTurn(r.odometer)
  const turnY = carY - turn.left * PX_PER_M
  c.strokeStyle = 'rgba(61, 155, 255, 0.25)'
  c.lineWidth = 22
  routePath(c, carX, carY, turnY, turn.right ? 1 : -1, w)
  c.strokeStyle = BLUE
  c.lineWidth = 11
  routePath(c, carX, carY, turnY, turn.right ? 1 : -1, w)
  // The car's arrow, with a soft halo.
  const halo = c.createRadialGradient(carX, carY, 4, carX, carY, 38)
  halo.addColorStop(0, 'rgba(61, 155, 255, 0.45)')
  halo.addColorStop(1, 'rgba(61, 155, 255, 0)')
  c.fillStyle = halo
  c.beginPath()
  c.arc(carX, carY, 38, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = WHITE
  c.strokeStyle = '#1a6fd1'
  c.lineWidth = 3
  c.beginPath()
  c.moveTo(carX, carY - 20)
  c.lineTo(carX + 14, carY + 14)
  c.lineTo(carX, carY + 6)
  c.lineTo(carX - 14, carY + 14)
  c.closePath()
  c.fill()
  c.stroke()
  // The next turn, top left.
  c.fillStyle = 'rgba(18, 24, 32, 0.94)'
  roundRect(c, x0 + 14, y0 + 14, 300, 96, 14)
  c.fill()
  c.fillStyle = '#1f7ae0'
  roundRect(c, x0 + 14, y0 + 14, 92, 96, 14)
  c.fill()
  turnArrow(c, x0 + 60, y0 + 64, turn.right ? 1 : -1)
  c.fillStyle = WHITE
  c.font = `600 34px ${FONT}`
  c.textAlign = 'left'
  c.textBaseline = 'alphabetic'
  c.fillText(sayDistance(turn.left), x0 + 122, y0 + 58)
  c.fillStyle = SOFT
  c.font = `500 19px ${FONT}`
  c.fillText(turn.street, x0 + 122, y0 + 90)
  // Arrival, along the foot.
  c.fillStyle = 'rgba(18, 24, 32, 0.94)'
  roundRect(c, x0 + 14, y0 + h - 58, w - 28, 44, 12)
  c.fill()
  const leftKm = Math.max(0.1, 14.2 - ((r.odometer * 1000) % 14000) / 1000)
  c.fillStyle = WHITE
  c.font = `600 20px ${FONT}`
  c.textBaseline = 'middle'
  c.fillText('12:48', x0 + 32, y0 + h - 36)
  c.fillStyle = SOFT
  c.font = `500 18px ${FONT}`
  c.fillText(`arrival  ·  ${leftKm.toFixed(1)} km  ·  ${Math.max(1, Math.round(leftKm * 1.3))} min`, x0 + 100, y0 + h - 36)
  c.restore()
}

function routePath(c: CanvasRenderingContext2D, x: number, y: number, turnY: number, side: number, w: number) {
  c.beginPath()
  c.moveTo(x, y)
  c.lineTo(x, turnY + 18)
  c.quadraticCurveTo(x, turnY, x + side * 18, turnY)
  c.lineTo(x + side * w, turnY)
  c.stroke()
}

function turnArrow(c: CanvasRenderingContext2D, x: number, y: number, side: number) {
  c.strokeStyle = WHITE
  c.fillStyle = WHITE
  c.lineWidth = 8
  c.lineCap = 'round'
  c.lineJoin = 'round'
  c.beginPath()
  c.moveTo(x - side * 8, y + 30)
  c.lineTo(x - side * 8, y - 2)
  c.quadraticCurveTo(x - side * 8, y - 12, x + side * 4, y - 12)
  c.lineTo(x + side * 10, y - 12)
  c.stroke()
  c.beginPath()
  c.moveTo(x + side * 26, y - 12)
  c.lineTo(x + side * 8, y - 28)
  c.lineTo(x + side * 8, y + 4)
  c.closePath()
  c.fill()
}

/** What is playing: the cover, the title and artist, how far through, the controls. */
function media(c: CanvasRenderingContext2D, now: number) {
  const x0 = 688
  const y0 = 50
  const w = 320
  const h = 276
  c.fillStyle = CARD
  roundRect(c, x0, y0, w, h, 16)
  c.fill()
  // The cover: an abstract dusk over water.
  const cover = c.createLinearGradient(0, y0 + 18, 0, y0 + 138)
  cover.addColorStop(0, '#ff8a4c')
  cover.addColorStop(0.55, '#b0407a')
  cover.addColorStop(1, '#2b2a6b')
  c.fillStyle = cover
  roundRect(c, x0 + 18, y0 + 18, 120, 120, 10)
  c.fill()
  c.fillStyle = 'rgba(255, 236, 200, 0.85)'
  c.beginPath()
  c.arc(x0 + 78, y0 + 92, 20, Math.PI, 0)
  c.fill()
  c.fillStyle = 'rgba(20, 22, 60, 0.85)'
  c.fillRect(x0 + 18, y0 + 92, 120, 46)
  c.fillStyle = WHITE
  c.font = `600 22px ${FONT}`
  c.textAlign = 'left'
  c.textBaseline = 'alphabetic'
  c.fillText('Coastal Drive', x0 + 152, y0 + 52)
  c.fillStyle = SOFT
  c.font = `500 18px ${FONT}`
  c.fillText('The Islanders', x0 + 152, y0 + 80)
  c.fillStyle = DIM
  c.font = `500 15px ${FONT}`
  c.fillText('Radio  ·  FM 98.4', x0 + 152, y0 + 106)
  // How far through: a 3:42 song, round and round.
  const length = 222
  const at = ((now % length) + length) % length
  c.fillStyle = '#2a333c'
  roundRect(c, x0 + 18, y0 + 162, w - 36, 6, 3)
  c.fill()
  c.fillStyle = WHITE
  roundRect(c, x0 + 18, y0 + 162, ((w - 36) * at) / length, 6, 3)
  c.fill()
  c.fillStyle = DIM
  c.font = `500 14px ${FONT}`
  c.fillText(clock(at), x0 + 18, y0 + 190)
  c.textAlign = 'right'
  c.fillText(clock(length), x0 + w - 18, y0 + 190)
  // Previous, pause, next.
  const cy = y0 + 236
  const cx = x0 + w / 2
  c.fillStyle = WHITE
  for (const side of [-1, 1]) {
    const x = cx + side * 80
    for (const k of [0, 1]) {
      c.beginPath()
      c.moveTo(x + side * (k * 14 - 8), cy - 10)
      c.lineTo(x + side * (k * 14 + 6), cy)
      c.lineTo(x + side * (k * 14 - 8), cy + 10)
      c.closePath()
      c.fill()
    }
  }
  c.beginPath()
  c.arc(cx, cy, 26, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = CARD
  c.fillRect(cx - 9, cy - 11, 6, 22)
  c.fillRect(cx + 3, cy - 11, 6, 22)
}

/** The trip: range from the fuel left, a fuel bar, the outside air and the distance covered. */
function trip(c: CanvasRenderingContext2D, r: ClusterReading) {
  const x0 = 688
  const y0 = 338
  const w = 320
  const h = 204
  c.fillStyle = CARD
  roundRect(c, x0, y0, w, h, 16)
  c.fill()
  c.textAlign = 'left'
  c.textBaseline = 'alphabetic'
  c.fillStyle = DIM
  c.font = `600 15px ${FONT}`
  c.fillText('RANGE', x0 + 20, y0 + 34)
  c.fillStyle = WHITE
  c.font = `300 52px ${FONT}`
  const range = String(rangeKm(r.fuel))
  c.fillText(range, x0 + 18, y0 + 90)
  const wRange = c.measureText(range).width
  c.fillStyle = SOFT
  c.font = `500 20px ${FONT}`
  c.fillText('km', x0 + 26 + wRange, y0 + 90)
  c.fillStyle = '#2a333c'
  roundRect(c, x0 + 20, y0 + 108, w - 40, 8, 4)
  c.fill()
  c.fillStyle = r.fuel < 0.12 ? '#ffb000' : '#4fd18b'
  roundRect(c, x0 + 20, y0 + 108, (w - 40) * Math.min(1, Math.max(0.02, r.fuel)), 8, 4)
  c.fill()
  c.fillStyle = DIM
  c.font = `500 15px ${FONT}`
  c.fillText('6.1 l/100 km average', x0 + 20, y0 + 144)
  c.fillStyle = SOFT
  c.font = `500 17px ${FONT}`
  c.fillText(`${Math.round(r.outside)}°C outside`, x0 + 20, y0 + 180)
  c.textAlign = 'right'
  c.fillText(`${Math.floor(r.odometer).toLocaleString('en-GB').replace(/,/g, ' ')} km`, x0 + w - 20, y0 + 180)
}

/** The soft keys along the foot: home, map (lit), media, phone, car, climate, settings. */
function dock(c: CanvasRenderingContext2D) {
  const y = 586
  c.fillStyle = '#0a0e13'
  c.fillRect(0, 554, WIDE, HIGH - 554)
  c.strokeStyle = 'rgba(255, 255, 255, 0.06)'
  c.lineWidth = 1
  line(c, 0, 554.5, WIDE, 554.5)
  const keys = ['home', 'map', 'media', 'phone', 'car', 'climate', 'settings'] as const
  keys.forEach((key, i) => {
    const x = 96 + i * 139
    if (key === 'map') {
      c.fillStyle = 'rgba(61, 155, 255, 0.18)'
      roundRect(c, x - 44, y - 24, 88, 48, 12)
      c.fill()
    }
    c.strokeStyle = key === 'map' ? BLUE : SOFT
    c.fillStyle = c.strokeStyle
    c.lineWidth = 3
    c.lineCap = 'round'
    c.lineJoin = 'round'
    glyph(c, key, x, y)
  })
}

function glyph(c: CanvasRenderingContext2D, key: string, x: number, y: number) {
  c.beginPath()
  switch (key) {
    case 'home':
      c.moveTo(x - 13, y - 1)
      c.lineTo(x, y - 13)
      c.lineTo(x + 13, y - 1)
      c.moveTo(x - 9, y - 4)
      c.lineTo(x - 9, y + 12)
      c.lineTo(x + 9, y + 12)
      c.lineTo(x + 9, y - 4)
      break
    case 'map':
      c.moveTo(x, y + 14)
      c.lineTo(x - 11, y - 1)
      c.arc(x, y - 4, 11, Math.PI * 0.85, Math.PI * 0.15)
      c.closePath()
      c.moveTo(x + 4, y - 4)
      c.arc(x, y - 4, 4, 0, Math.PI * 2)
      break
    case 'media':
      c.moveTo(x - 6, y + 9)
      c.lineTo(x - 6, y - 12)
      c.lineTo(x + 10, y - 15)
      c.lineTo(x + 10, y + 6)
      c.moveTo(x - 6, y + 9)
      c.arc(x - 10, y + 9, 4, 0, Math.PI * 2)
      c.moveTo(x + 10, y + 6)
      c.arc(x + 6, y + 6, 4, 0, Math.PI * 2)
      break
    case 'phone':
      roundRect(c, x - 8, y - 14, 16, 28, 4)
      c.moveTo(x - 3, y + 9)
      c.lineTo(x + 3, y + 9)
      break
    case 'car':
      c.moveTo(x - 16, y + 6)
      c.lineTo(x - 16, y - 1)
      c.lineTo(x - 9, y - 10)
      c.lineTo(x + 9, y - 10)
      c.lineTo(x + 16, y - 1)
      c.lineTo(x + 16, y + 6)
      c.closePath()
      c.moveTo(x - 7, y + 9)
      c.arc(x - 10, y + 9, 3, 0, Math.PI * 2)
      c.moveTo(x + 13, y + 9)
      c.arc(x + 10, y + 9, 3, 0, Math.PI * 2)
      break
    case 'climate':
      for (const k of [-8, 0, 8]) {
        c.moveTo(x + k, y + 12)
        c.bezierCurveTo(x + k - 6, y + 4, x + k + 6, y - 4, x + k, y - 13)
      }
      break
    case 'settings':
      c.arc(x, y, 6, 0, Math.PI * 2)
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4
        c.moveTo(x + Math.cos(a) * 10, y + Math.sin(a) * 10)
        c.lineTo(x + Math.cos(a) * 14, y + Math.sin(a) * 14)
      }
      break
  }
  c.stroke()
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** A steady pseudo-random number 0 to 1 for an integer: the map's blocks and buildings stay put as it scrolls. */
function hash(n: number) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

function line(c: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) {
  c.beginPath()
  c.moveTo(x0, y0)
  c.lineTo(x1, y1)
  c.stroke()
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2)
  c.beginPath()
  c.moveTo(x + r, y)
  c.arcTo(x + w, y, x + w, y + h, r)
  c.arcTo(x + w, y + h, x, y + h, r)
  c.arcTo(x, y + h, x, y, r)
  c.arcTo(x, y, x + w, y, r)
  c.closePath()
}

/** The screen on one model's InfoFace material. */
export class InfoFace {
  private readonly canvas = document.createElement('canvas')
  private readonly c: CanvasRenderingContext2D
  readonly texture: CanvasTexture
  private readonly was: Undrawn
  private readonly material: MeshStandardMaterial
  private readonly shown: ClusterReading = { ...AT_REST }
  private last = -Infinity
  private lastText = ''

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
    this.was = glowFromDrawing(material, this.texture, 'aster-info-face')
    this.draw(0)
  }

  /** A reading at time `now` (s): drawn again if it is due and the map, the turn, the range or the song has moved. */
  show(r: ClusterReading, now: number, force = false) {
    Object.assign(this.shown, r)
    const text = `${r.on}|${Math.round(r.odometer * 500)}|${rangeKm(r.fuel)}|${Math.round(r.outside)}|${Math.floor(now)}`
    if (!force && (now - this.last < (small ? 1 / 6 : 1 / 10) || text === this.lastText)) return
    this.last = now
    this.lastText = text
    this.draw(now)
  }

  private draw(now: number) {
    drawInfo(this.c, this.shown, now)
    this.texture.needsUpdate = true
  }

  dispose() {
    undoGlow(this.material, this.was)
    this.texture.dispose()
  }
}

/** The screens now on a model (one per car shown): the test drive keeps them live. */
export const infoFaces = new Set<InfoFace>()

/** Shows a reading on every screen (the test drive, each frame it can be seen). */
export function showInfo(r: ClusterReading, now: number, force = false) {
  for (const face of infoFaces) face.show(r, now, force)
}
