import {
  CanvasTexture, CircleGeometry, Color, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, Vector3,
  type BufferAttribute, type BufferGeometry, type Material, type Object3D, type Texture,
} from 'three'
import { DIAL_IDS, DIALS, screenLines, TELL_TALES, tellTales, type DialId } from '../sim/dash.ts'
import { LAMP, type LampLevels } from '../sim/lamps.ts'
import type { Truck } from '../sim/truck.ts'
import { SYMBOL_PATHS, type SymbolId } from '../ui/symbolPaths.ts'
import { truckNight } from './truckNight.ts'

/**
 * What is drawn in the Titan's cab rather than modelled (TRUCK_REVAMP.md 4.5): the dials' faces, the tell-tales, the small screen,
 * the symbols on the switches and on the gear knob; and the cab's own light at night (its lamp, and the glow of the instruments).
 * Laid on the model when it loads, at the places and sizes its nodes give (blender/cabinside.py), so the truck's page has them
 * too; the live parts move with the truck while a rig poses it.
 *
 * A face hangs from the mesh it lies on, so it hides with it in the views that leave the cab out. The live canvas is drawn again
 * only when something on it changes; nothing is allocated in a frame that changes nothing.
 */

const TONE = { green: '#4fe08a', blue: '#5ab0ff', amber: '#ffae2b', red: '#ff4b3a' } as const
const INK = '#e9ecec', FAINT = '#8c9498', PANEL = '#0c0d0e', NEEDLE_SWEEP = 260
const FONT = '"Barlow Condensed","Roboto Condensed","Arial Narrow",Arial,sans-serif'

/** The rocker switches (`switch` in their nodes' extras): symbol, colour when on, and their lamp's bit. */
const ROCKERS: Record<string, { symbol: SymbolId; tone: keyof typeof TONE; bit: number }> = {
  driving: { symbol: 'driving', tone: 'blue', bit: LAMP.driving }, roof: { symbol: 'roof', tone: 'blue', bit: LAMP.roof },
  fog: { symbol: 'fogFront', tone: 'green', bit: LAMP.fog }, rearFog: { symbol: 'fogRear', tone: 'amber', bit: LAMP.rearFog },
  work: { symbol: 'work', tone: 'amber', bit: LAMP.work }, hazard: { symbol: 'hazard', tone: 'red', bit: LAMP.hazards },
  beacon: { symbol: 'beacon', tone: 'amber', bit: LAMP.beacon }, cab: { symbol: 'cab', tone: 'green', bit: LAMP.cab },
  frontDrive: { symbol: 'frontDrive', tone: 'green', bit: 0 },
}
export const ROCKER_IDS = Object.keys(ROCKERS)

const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas')
  c.width = Math.round(w)
  c.height = Math.round(h)
  return c
}
const textureOf = (c: HTMLCanvasElement) => {
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** Draws a symbol `size` px high, centred on (x, y). */
function symbol(g: CanvasRenderingContext2D, id: SymbolId, x: number, y: number, size: number, colour: string, weight = 1.5) {
  g.save()
  g.translate(x, y)
  g.scale(size / 16, size / 16)
  g.translate(-12, -8)
  g.lineWidth = weight
  g.lineCap = g.lineJoin = 'round'
  g.strokeStyle = colour
  g.stroke(new Path2D(SYMBOL_PATHS[id]))
  g.restore()
}

/** A dial's face, its middle at (x, y), radius r px. */
function dialFace(g: CanvasRenderingContext2D, id: DialId, x: number, y: number, r: number) {
  const d = DIALS[id], big = r > 100
  // Canvas angles run clockwise from the right; the sweep starts 130° left of straight up.
  const at = (v: number) => ((-90 - NEEDLE_SWEEP / 2 + (NEEDLE_SWEEP * (v - d.from)) / (d.to - d.from)) * Math.PI) / 180
  g.fillStyle = PANEL
  g.beginPath()
  g.arc(x, y, r * 1.02, 0, 7)
  g.fill()
  g.lineCap = 'butt'
  for (const [from, to, tone] of d.bands) {
    g.strokeStyle = TONE[tone]
    g.lineWidth = r * (big ? 0.05 : 0.09)
    g.beginPath()
    g.arc(x, y, r * (big ? 0.93 : 0.9), at(from), at(to))
    g.stroke()
  }
  const mark = (v: number, long: number, wide: number, colour: string) => {
    const a = at(v), c = Math.cos(a), s = Math.sin(a), out = r * (big ? 0.95 : 0.94)
    g.strokeStyle = colour
    g.lineWidth = wide
    g.beginPath()
    g.moveTo(x + c * out, y + s * out)
    g.lineTo(x + c * (out - long), y + s * (out - long))
    g.stroke()
  }
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const n = Math.round((d.to - d.from) / d.step)
  for (let k = 0; k <= n; k++) {
    const v = d.from + k * d.step
    if (k < n) for (let j = 1; j < d.minor; j++) mark(v + (d.step * j) / d.minor, r * 0.08, r * 0.013, FAINT)
    mark(v, r * (big ? 0.15 : 0.2), r * (big ? 0.028 : 0.05), INK)
    const a = at(v)
    g.fillStyle = INK
    g.font = `600 ${Math.round(r * (big ? 0.2 : 0.34))}px ${FONT}`
    const text = id === 'Fuel' ? ['0', '½', '1'][k] : String(v / d.per)
    g.fillText(text, x + Math.cos(a) * r * (big ? 0.65 : 0.5), y + Math.sin(a) * r * (big ? 0.65 : 0.5))
  }
  g.fillStyle = FAINT
  g.font = `600 ${Math.round(r * (big ? 0.12 : 0.27))}px ${FONT}`
  g.fillText(d.label, x, y + r * (big ? 0.44 : 0.72))
}

const firstMesh = (o: Object3D | undefined | null): Mesh | null => {
  let found: Mesh | null = null
  o?.traverse((c) => { if (!found && (c as Mesh).isMesh) found = c as Mesh })
  return found
}

/** A flat face looking back at the driver from a panel's frame (X left, Y up, Z into it), `out` m toward the driver. */
function lay(owner: Mesh, frame: Object3D, x: number, y: number, out: number, geometry: BufferGeometry, material: Material) {
  const m = new Mesh(geometry, material)
  m.rotation.y = Math.PI
  m.position.set(x, y, -out)
  m.raycast = () => {} // a pick goes to the part behind it
  m.updateMatrix()
  // From the frame's axes into the owner's, once: nothing here moves against its owner.
  m.matrix.premultiply(frame.matrixWorld).premultiply(new Matrix4().copy(owner.matrixWorld).invert())
  m.matrix.decompose(m.position, m.quaternion, m.scale)
  owner.add(m)
  m.updateMatrixWorld(true)
  return m
}
/** Puts a face's texture coordinates on a piece of its texture: (u0, v0) its lower left. */
function crop(g: BufferGeometry, u0: number, v0: number, u1: number, v1: number) {
  const uv = g.attributes.uv as BufferAttribute
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0))
  return g
}

const WARM = new Color(1, 0.84, 0.62), GLOW = new Color(0.75, 0.9, 1)
/** The meshes the cab's own light falls on. */
const LIT_INSIDE = /^(CabInterior|CabShell|CabTrim|DoorPanel_|Seat|SteeringWheelRim|SteeringColumn|GearLever|PedalArm_|HandValve|HeadSwitch|LockSwitch|Switch_|FrontDriveSwitch|EngineBrakeStalk|LampStalk|GaugeFace_)/

export class CabFaces {
  private readonly made: Mesh[] = []
  private readonly textures: Texture[] = []
  private readonly live: HTMLCanvasElement
  private readonly liveMap: CanvasTexture
  private readonly liveLook: MeshBasicMaterial
  private readonly dials: MeshStandardMaterial
  private readonly plates: MeshBasicMaterial
  private readonly rockers: { on: (t: Truck) => boolean; look: MeshBasicMaterial; lit: Color }[] = []
  private readonly lit: MeshStandardMaterial[] = []
  private readonly needles: MeshStandardMaterial[] = []
  private readonly light = {
    cabLampAt: { value: new Vector3() }, cabLamp: { value: new Color(0, 0, 0) }, cabGlowAt: { value: new Vector3() }, cabGlow: { value: new Color(0, 0, 0) },
  }
  private readonly lampAt = new Vector3(0, 0, 0)
  private readonly glowAt = new Vector3(0, 0, 0)
  private readonly cab: Object3D
  private shown = -1
  private words = ''

  static on(root: Object3D): CabFaces | null {
    if (typeof document === 'undefined') return null
    const cluster = root.getObjectByName('Cluster'), cab = root.getObjectByName('Cab')
    return cluster && cab ? new CabFaces(root, cluster, cab) : null
  }

  private constructor(root: Object3D, cluster: Object3D, cab: Object3D) {
    this.cab = cab
    root.updateMatrixWorld(true)
    const small = window.matchMedia('(pointer: coarse)').matches
    const owner = firstMesh(root.getObjectByName('CabInterior'))!
    const e = cluster.userData as { size_m: [number, number]; dials: Record<string, number[]>; screen: number[]; tells: number[] }

    // The dials, on one canvas; each face a disc cut from it.
    const px = small ? 1500 : 2400, r0 = Math.max(...Object.values(e.dials).map((d) => d[2]))
    const cell = Math.round(2 * r0 * px), sheet = canvas(cell * 2 + Math.round(cell * 0.92), cell), g = sheet.getContext('2d')!
    g.fillStyle = PANEL
    g.fillRect(0, 0, sheet.width, sheet.height)
    const sheetMap = this.keep(textureOf(sheet))
    this.dials = new MeshStandardMaterial({ name: 'DialFaces', map: sheetMap, emissiveMap: sheetMap, emissive: new Color(0.86, 0.95, 1), emissiveIntensity: 0, roughness: 0.6, metalness: 0 })
    let k = 0
    for (const id of DIAL_IDS) {
      const [, , r] = e.dials[id], big = r === r0, i = k++
      const step = cell * 0.46
      const x = big ? cell * (i + 0.5) : cell * 2 + step * (((i - 2) % 2) + 0.5), y = big ? cell / 2 : step * (Math.floor((i - 2) / 2) + 0.5)
      dialFace(g, id, x, y, r * px * (big ? 1 : Math.min(1, step / 2.04 / (r * px))))
      const mesh = firstMesh(root.getObjectByName(`GaugeFace_${id}`)), gauge = root.getObjectByName(`Gauge_${id}`)
      if (!mesh || !gauge) continue
      const half = big ? r * px : Math.min(r * px, step / 2.04)
      const disc = crop(new CircleGeometry(r, 40), (x - half) / sheet.width, 1 - (y + half) / sheet.height, (x + half) / sheet.width, 1 - (y - half) / sheet.height)
      this.made.push(lay(mesh, gauge, 0, 0, 0.0016, disc, this.dials))
    }

    // The tell-tales and the screen, live.
    this.live = canvas(1024, 320)
    this.liveMap = this.keep(textureOf(this.live))
    this.liveLook = new MeshBasicMaterial({ name: 'LiveInstruments', map: this.liveMap, toneMapped: false })
    const [tw, th, tx, ty] = e.tells, [sw, sh, sx, sy] = e.screen
    this.made.push(lay(owner, cluster, tx, ty, 0.001, crop(new PlaneGeometry(tw, th), 0, 1 - 64 / 320, 1, 1), this.liveLook))
    this.made.push(lay(owner, cluster, sx, sy, 0.001, crop(new PlaneGeometry(sw, sh), 0, 0, 0.25, 256 / 320), this.liveLook))
    this.drawLive(0, null)

    // The symbols on the switches, the two knobs' positions and the gate's pattern on the lever.
    const c = 128, plates = canvas(c * 5, c * 3), p = plates.getContext('2d')!
    p.textAlign = 'center'
    p.textBaseline = 'middle'
    const platesMap = this.keep(textureOf(plates))
    this.plates = new MeshBasicMaterial({ name: 'CabPlates', map: platesMap, transparent: true, toneMapped: false, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })
    const cut = (g_: BufferGeometry, col: number, row: number) => crop(g_, col / 5, 1 - (row + 1) / 3, (col + 1) / 5, 1 - row / 3)
    ROCKER_IDS.forEach((id, i) => {
      const s = ROCKERS[id], col = i % 5, row = Math.floor(i / 5)
      symbol(p, s.symbol, (col + 0.5) * c, (row + 0.5) * c, 62, '#ffffff', 1.7)
      const node = root.getObjectByName(id === 'frontDrive' ? 'FrontDriveSwitch' : `Switch_${id}`), mesh = firstMesh(node)
      if (!node || !mesh) return
      const look = this.plates.clone()
      const lit = new Color(TONE[s.tone])
      this.rockers.push({ on: id === 'frontDrive' ? (t) => t.drive.frontDrive > 0 : (t) => (t.drive.lamps & s.bit) !== 0, look, lit })
      this.made.push(lay(mesh, node, 0, 0, 0.0092, cut(new PlaneGeometry(0.046, 0.046), col, row), look))
    })
    const round = (col: number, marks: [number, string | SymbolId, boolean][], size: number) => {
      for (const [deg, what, drawn] of marks) {
        const a = ((deg - 90) * Math.PI) / 180, x = (col + 0.5) * c + Math.cos(a) * 51, y = 2.5 * c + Math.sin(a) * 51
        if (drawn) symbol(p, what as SymbolId, x, y, size, '#ffffff', 1.8)
        else {
          p.fillStyle = '#ffffff'
          p.font = `600 ${size}px ${FONT}`
          p.fillText(what, x, y)
        }
      }
    }
    round(0, [[-40, 'A', false], [0, '0', false], [40, 'side', true], [80, 'dipped', true]], 19)
    round(1, [[0, '0', false], [-40, '1', false], [-80, '2', false], [-120, '3', false]], 21)
    p.strokeStyle = p.fillStyle = '#ffffff'
    p.lineWidth = 5
    p.lineCap = 'round'
    const kx = 2.5 * c, ky = 2.5 * c
    p.beginPath()
    for (const x of [-30, 0, 30]) {
      p.moveTo(kx + x, ky - 24)
      p.lineTo(kx + x, ky + 24)
    }
    p.moveTo(kx - 30, ky)
    p.lineTo(kx + 30, ky)
    p.stroke()
    p.font = `700 23px ${FONT}`
    for (const [x, a, b] of [[-30, 'R', 'L'], [0, '1·5', '2·6'], [30, '3·7', '4·8']] as const) {
      p.fillText(a, kx + x * 1.12, ky - 41)
      p.fillText(b, kx + x * 1.12, ky + 43)
    }
    for (const [name, col, size, out, on] of [['HeadSwitch', 0, 0.086, 0.001, owner], ['LockSwitch', 1, 0.076, 0.001, owner], ['KnobPlate', 2, 0.066, 0.0004, firstMesh(root.getObjectByName('GearLeverBody'))]] as const) {
      const node = root.getObjectByName(name)
      if (node && on) this.made.push(lay(on, node, 0, 0, out, cut(new PlaneGeometry(size, size), col, 2), this.plates))
    }

    // The cab's own light, in the shaders of the parts it falls on: no light added to the scene, so nothing outside pays for it.
    const lamp = root.getObjectByName('Lit_cab')
    const place = (o: Object3D | undefined, fallback: Vector3, into: Vector3) => {
      const mesh = firstMesh(o ?? null)
      if (mesh) {
        mesh.geometry.computeBoundingBox()
        mesh.geometry.boundingBox!.getCenter(into).applyMatrix4(mesh.matrixWorld)
      } else into.copy(fallback)
      cab.worldToLocal(into)
    }
    place(lamp, new Vector3(0, 3.2, 3.1), this.lampAt)
    this.lampAt.y -= 0.06
    cab.worldToLocal(cluster.localToWorld(this.glowAt.set(0, 0.02, -0.22)))
    root.traverse((o) => {
      const mesh = o as Mesh
      if (!mesh.isMesh || this.made.includes(mesh) || !(LIT_INSIDE.test(o.name) || (o.parent && LIT_INSIDE.test(o.parent.name)))) return
      const m = mesh.material as MeshStandardMaterial
      if (!m.isMeshStandardMaterial || this.lit.includes(m)) return
      this.lit.push(m)
      m.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, this.light)
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>
            uniform vec3 cabLampAt, cabLamp, cabGlowAt, cabGlow;
            vec3 cabLit(vec3 at, vec3 colour, vec3 n, vec3 p) {
              vec3 d = (viewMatrix * vec4(at, 1.0)).xyz - p;
              float r2 = dot(d, d);
              return colour * (0.12 + 0.88 * max(0.0, dot(n, d * inversesqrt(r2 + 1e-5)))) / (0.25 + r2);
            }`)
          // The sky and the ground reach in only through the windows, and off the trim: less of them, and less of their colour.
          .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
            #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
              irradiance = mix(vec3(dot(irradiance, vec3(0.2126, 0.7152, 0.0722))), irradiance, 0.4);
              iblIrradiance = mix(vec3(dot(iblIrradiance, vec3(0.2126, 0.7152, 0.0722))), iblIrradiance, 0.25) * vec3(0.85, 0.83, 0.8);
              radiance = mix(vec3(dot(radiance, vec3(0.2126, 0.7152, 0.0722))), radiance, 0.25) * 0.5;
            #endif`)
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            if (cabLamp.r + cabGlow.r > 0.0) totalEmissiveRadiance += diffuseColor.rgb * (cabLit(cabLampAt, cabLamp, normal, -vViewPosition) + cabLit(cabGlowAt, cabGlow, normal, -vViewPosition));`)
      }
      m.customProgramCacheKey = () => 'titan-cab-light'
      m.needsUpdate = true
    })
    for (const id of DIAL_IDS) root.getObjectByName(`Needle_${id}`)?.traverse((o) => {
      const m = (o as Mesh).material as MeshStandardMaterial | undefined
      if (!m?.isMeshStandardMaterial || m.name !== 'Needle') return
      this.needles.push(m)
    })
    this.rest()
  }

  private keep<T extends Texture>(t: T) {
    this.textures.push(t)
    return t
  }

  private drawLive(tells: number, screen: ReturnType<typeof screenLines>) {
    const g = this.live.getContext('2d')!
    g.fillStyle = '#040505'
    g.fillRect(0, 0, 1024, 320)
    const w = 1024 / TELL_TALES.length
    TELL_TALES.forEach((s, i) => symbol(g, s.symbol, (i + 0.5) * w, 32, 32, tells & (1 << i) ? TONE[s.tone] : '#121415', 1.7))
    if (screen) {
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillStyle = '#dfe9ee'
      g.font = `700 138px ${FONT}`
      g.fillText(screen.gear, 128, 158)
      g.font = `600 40px ${FONT}`
      g.fillStyle = '#9fb0b9'
      g.fillText(screen.chosen, 128, 250)
      if (screen.note) {
        g.fillStyle = screen.warn ? TONE.red : '#9fb0b9'
        g.fillText(screen.note, 128, 293)
      }
    }
    this.liveMap.needsUpdate = true
  }

  /** The faces for the truck now: called with its lamps' levels by whatever poses it (truckPose.ts). */
  update(t: Truck, levels: LampLevels) {
    const bits = tellTales(t, levels), s = screenLines(t), words = s ? `${s.gear}|${s.chosen}|${s.note}` : ''
    if (bits !== this.shown || words !== this.words) {
      this.shown = bits
      this.words = words
      this.drawLive(bits, s)
    }
    const dash = levels.marker, night = truckNight.amount
    this.dials.emissiveIntensity = dash * 0.5 * truckNight.boost
    // Set each frame: the viewer puts a part's own glow back when it paints the model again.
    for (const m of this.needles) m.emissive.copy(m.color).multiplyScalar(dash * 0.6 * truckNight.boost)
    // By day a symbol is as white as its paint; at night it shows by its own light, with the dash lighting on.
    const plain = 0.75 * (1 - night) + night * (dash ? 0.4 : 0.03)
    this.plates.color.setScalar(plain)
    this.liveLook.color.setScalar(1 - 0.45 * night)
    for (const r of this.rockers) if (r.on(t)) r.look.color.copy(r.lit).multiplyScalar(1 - 0.35 * night)
    else r.look.color.setScalar(plain)
    const u = this.light
    u.cabLamp.value.copy(WARM).multiplyScalar(levels.cab * 0.9 * truckNight.boost)
    u.cabGlow.value.copy(GLOW).multiplyScalar(dash * night * 0.012 * truckNight.boost)
    this.cab.localToWorld(u.cabLampAt.value.copy(this.lampAt))
    this.cab.localToWorld(u.cabGlowAt.value.copy(this.glowAt))
  }

  /** As the truck stands on its page: the key off, nothing lit. */
  rest() {
    this.shown = -1
    this.words = ''
    this.drawLive(0, null)
    this.dials.emissiveIntensity = 0
    for (const m of this.needles) m.emissive.setScalar(0)
    this.plates.color.setScalar(0.75)
    this.liveLook.color.setScalar(1)
    for (const r of this.rockers) r.look.color.setScalar(0.75)
    this.light.cabLamp.value.setScalar(0)
    this.light.cabGlow.value.setScalar(0)
  }

  dispose() {
    for (const m of this.made) {
      m.removeFromParent()
      m.geometry.dispose()
    }
    for (const m of this.lit) {
      m.onBeforeCompile = () => {}
      m.customProgramCacheKey = () => ''
      m.needsUpdate = true
    }
    for (const m of [this.dials, this.liveLook, this.plates, ...this.rockers.map((r) => r.look)]) m.dispose()
    for (const t of this.textures) t.dispose()
  }
}

/** Each model's faces, for the rigs that pose it. */
const laid = new WeakMap<Object3D, CabFaces>()
export const cabFacesOf = (root: Object3D) => laid.get(root) ?? null
/** Lays them on a model as it loads; gives back what takes them off. */
export function layCabFaces(root: Object3D) {
  const faces = CabFaces.on(root)
  if (!faces) return () => {}
  laid.set(root, faces)
  return () => {
    laid.delete(root)
    faces.dispose()
  }
}
