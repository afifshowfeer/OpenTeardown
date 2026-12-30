import {
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Mesh,
  ShaderChunk,
  type BufferGeometry,
  type Material,
  type MeshStandardMaterial,
  type Object3D,
  type WebGLProgramParametersWithUniforms,
} from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { placementMatrix, type ScatterFile } from './worldData.ts'
import { GRAPHICS, type Graphics } from './graphics.ts'
import { impostorGeometry, impostorMaterial, type ImpostorSpec } from './worldImpostor.ts'
import type { WorldTextures } from './worldTextures.ts'
import { replace } from './shaderPatch.ts'
import { underHills } from './worldHills.ts'
import { CABIN_GLSL, cabinPlants, cabinToCar } from './cabinCut.ts'
import type { IslandMap } from './worldIsland.ts'

/**
 * Trees, rocks, bushes and plants (world/export/scatter.json + scatter.glb): each kind has a near and a far version,
 * drawn as one InstancedMesh per version per material, the near one within draw[0] m of the camera and the far one
 * out to draw[1] m. Trees and bushes also have a middle version, to `mid_to` m, and are pictures past it
 * (worldImpostor.ts). Every placement's matrix is worked out once; choosing what to draw is a pass over a grid of
 * 32 m cells around the camera, redone when the camera has moved a couple of metres.
 *
 * Versions cross-fade over `FADE` m round the distance where they change by a screen-door dither: the next one fades in
 * behind the last, then the last fades out, so a tree never pops and the sky never shows through it. On the
 * Light graphics level (graphics.ts) trees and rocks thin out past `thinFrom`; which ones go is fixed per placement,
 * so the same trees stay as the camera moves.
 */

const CELL = 32
const MOVE = 2
/** Width of the cross-fade from one version to the next, m (centred on the distance where they change). */
export const FADE = 6
/** The same where leaves have plain edges and the dither shows as a pattern of dots: over sooner, m. */
const PLAIN_FADE = 2
/** Kinds whose far end is at most this are small plants (Light brings them in by `plants`). */
const PLANT_FAR = 100

interface Version {
  meshes: InstancedMesh[]
  fades: Float32Array[]
  /** The far pictures: drawn with the other kinds whose pictures are the same size, in one mesh, as layer `layer` of its pictures. */
  pictures?: Pictures
  layer?: number
}

/** The far pictures of several kinds in one instanced mesh (worldImpostor.ts): each kind's placements after the last kind's. */
interface Pictures { mesh: InstancedMesh; fades: Float32Array; kinds: Float32Array; count: number }

/** A kind's far pictures: the material it shares with the kinds whose pictures are the same size, and its layer there. */
export interface Picture { material: MeshStandardMaterial; layer: number }

/**
 * The order things are drawn in, nearest first (docs/PERFORMANCE.md 3.1): a pixel that is already covered costs nothing, and
 * leaves are the dearest pixels on the island. The near versions come before the car's surroundings (0) and the land (1), the
 * pictures after them. Within a version each kind's instances are in order of distance too (`nearestFirst`).
 */
export const DRAW_ORDER = { near: -3, mid: -2, far: 3 }

/**
 * Writes into `out` the numbers 0 to `count` − 1 in order of `distance` (m): a counting sort on half metres, so it takes one
 * pass whatever the number of trees. `bins` is its working room. Pure, for the tests.
 */
export function nearestFirst(distance: Float32Array, count: number, out: Int32Array, bins: Uint32Array) {
  const last = bins.length - 1
  const bin = (d: number) => Math.min(last, (d * 2) | 0)
  bins.fill(0)
  for (let n = 0; n < count; n++) bins[bin(distance[n])]++
  for (let b = 0, at = 0; b <= last; b++) {
    const here = bins[b]
    bins[b] = at
    at += here
  }
  for (let n = 0; n < count; n++) out[bins[bin(distance[n])]++] = n
}

/** The layer of the car's shadow casters (carProxy.ts): the sun's shadow camera sees it, the cameras do not. */
export const SHADOW_LAYER = 1
/**
 * The layer of the land's shadow casters: the shadow-only copies here, and the objects' meshes (World enables it on them). The sun
 * draws them into its cached map (worldShadow.ts); the cameras do not see the copies.
 */
export const STATIC_LAYER = 5

/**
 * The sun's shadow box in build axes: centre, the sun's direction `d` (towards the sun), the box's two cross axes
 * (`e1` level, `e2` = d × e1) and its half size, m.
 */
export interface ShadowBox {
  x: number; y: number; z: number
  d: [number, number, number]
  e1: [number, number, number]
  e2: [number, number, number]
  half: number
}

/** The shadow box from the sun's direction and its size (`frustum` m across), centred at (x, y, z). */
export function shadowBox(sun: [number, number, number], frustum: number, out?: ShadowBox): ShadowBox {
  const l = Math.hypot(sun[0], sun[1], sun[2])
  const d: [number, number, number] = [sun[0] / l, sun[1] / l, sun[2] / l]
  // Level and across the sun: d × up, normalised; then e2 = e1 × d (in the sun's vertical plane).
  const h = Math.hypot(d[0], d[1]) || 1
  const e1: [number, number, number] = [d[1] / h, -d[0] / h, 0]
  const e2: [number, number, number] = [e1[1] * d[2] - e1[2] * d[1], e1[2] * d[0] - e1[0] * d[2], e1[0] * d[1] - e1[1] * d[0]]
  const box = out ?? { x: 0, y: 0, z: 0, d, e1, e2, half: frustum / 2 }
  box.d = d
  box.e1 = e1
  box.e2 = e2
  box.half = frustum / 2
  return box
}

/**
 * Whether an upright object standing at (x, y, z), `height` tall and `crown` round (at most that far from its axis
 * anywhere), can shadow anything in the box: whether it reaches into the box's prism along the sun. The axis from
 * foot to top projects onto each cross axis as an interval, widened by the crown and `margin`.
 */
export function inShadowBox(b: ShadowBox, x: number, y: number, z: number, height: number, crown: number, margin = 0) {
  const qx = x - b.x, qy = y - b.y, qz = z - b.z
  const reach = b.half + crown + margin
  const u = qx * b.e1[0] + qy * b.e1[1] + qz * b.e1[2]
  const u1 = u + height * b.e1[2]
  if (Math.min(u, u1) > reach || Math.max(u, u1) < -reach) return false
  const v = qx * b.e2[0] + qy * b.e2[1] + qz * b.e2[2]
  const v1 = v + height * b.e2[2]
  return !(Math.min(v, v1) > reach || Math.max(v, v1) < -reach)
}

/**
 * What a camera sees, from above: the way it looks (unit, build axes) and the sine and cosine of the half angle that
 * holds every ray of its picture. Null where it looks so far up or down that it sees all round it.
 */
export interface View { x: number; y: number; sin: number; cos: number }

/** The lists are made for this much more than the camera sees, rad: it may turn so far before they are made again. */
export const TURN = 0.16
/** Whatever stands this near the camera is always in the lists, m. */
const ROUND = 10

/**
 * The view of a camera that looks along (fx, fy, fz) with its right hand along (rx, ry, rz), unit and in build axes, and
 * sees tanH to each side and tanV up and down; `more`: how much wider to make it, rad.
 */
export function viewOf(f: ArrayLike<number>, r: ArrayLike<number>, tanH: number, tanV: number, more = TURN): View | null {
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2]]
  const l = Math.hypot(f[0], f[1])
  if (l < 0.2) return null
  const x = f[0] / l, y = f[1] / l
  let half = 0
  for (const h of [-tanH, tanH]) {
    for (const v of [-tanV, tanV]) {
      const px = f[0] + h * r[0] + v * u[0], py = f[1] + h * r[1] + v * u[1]
      half = Math.max(half, Math.abs(Math.atan2(x * py - y * px, x * px + y * py)))
    }
  }
  half += more
  return half < 1.5 ? { x, y, sin: Math.sin(half), cos: Math.cos(half) } : null
}

/** Whether something `r` m round at (dx, dy) from the camera can be in the view. */
export const inView = (w: View, dx: number, dy: number, r: number) =>
  Math.abs(w.x * dy - w.y * dx) * w.cos - (w.x * dx + w.y * dy) * w.sin < r

/**
 * Whether the shadow of something `height` tall and `crown` round, (dx, dy) from the camera, can fall on anything in the view:
 * it lies along the ground away from the sun, so the strip from its foot to the shadow's end is tried a crown's width at a
 * time. The end is where it would be on land falling away from the sun one in two and a half (`FALLS`); level ground is nearer.
 */
export function shadowInView(w: View, b: Pick<ShadowBox, 'd'>, dx: number, dy: number, height: number, crown: number, margin = 0) {
  const level = Math.hypot(b.d[0], b.d[1])
  if (level < 1e-6) return inView(w, dx, dy, crown + margin)
  const x = -b.d[0] / level, y = -b.d[1] / level
  const long = height / Math.max(0.1, b.d[2] / level - FALLS)
  const steps = Math.max(1, Math.ceil(long / (2 * crown)))
  const step = long / steps
  for (let k = 0; k <= steps; k++) {
    if (inView(w, dx + x * step * k, dy + y * step * k, crown + step / 2 + margin)) return true
  }
  return false
}
const FALLS = 0.4

/** How far the car may move between scatter updates (MOVE) and more: the shadow lists' margin, m. */
const SHADOW_MARGIN = 3
/** Nothing further than this from the camera can shadow the box round the car, m. */
const SHADOW_REACH = 130
interface Kind {
  name: string
  draw: [number, number]
  midTo?: number
  near: Version
  mid: Version | null
  far: Version
  /**
   * Shadow-only copies (SHADOW_LAYER) for the placements in the shadow box: of the middle version, or where there is
   * none of the near one on Full and the far one below it.
   */
  shadow: InstancedMesh[]
  shadowLight: InstancedMesh[]
  /** The kind's height and crown radius at scale 1 for the shadow box test (generous where the export has none), m. */
  height: number
  crown: number
  /** Every placement's matrix (16 floats each) and position (x, y). */
  matrices: Float32Array
  xy: Float32Array
  /** A fixed number in [0, 1) per placement: thinning keeps those under its fraction. */
  rank: Float32Array
  /** The kind's first placement in the standing offsets. */
  first: number
  /** Placement indices by grid cell. */
  cells: Map<number, number[]>
}

/** Where the drawn ground lies at every placement, by the terrain level drawn there (scatter_ground.bin). */
export interface Standing {
  offsets: Int8Array
  step: number
  levels: number
}

/** What the scatter asks of the terrain (worldTerrain.ts): the level drawn at a place, and a count of its changes. */
export interface DrawnGround {
  levelAt(x: number, y: number): number
  changes: number
}

/**
 * How far to move placement `i` (of the whole file) up or down so it stands on the ground drawn at terrain level
 * `level`: coarse levels cut the corners of steep land, and stones there hung a metre in the air. A level between two
 * (the land blending into the next, worldTerrain.ts levelAt) stands between their offsets.
 */
export function standOff(s: Standing, i: number, level: number) {
  const at = (l: number) => (l < 1 ? 0 : s.offsets[i * s.levels + Math.min(l, s.levels) - 1] * s.step)
  const low = Math.floor(level), share = level - low
  return share > 0 ? at(low) + (at(low + 1) - at(low)) * share : at(low)
}

const cellKey = (cx: number, cy: number) => (cx + 1000) * 4096 + (cy + 1000)

/** Kinds whose near version casts a shadow (small plants would only add cost). */
const SHADOWS = new Set(['fir', 'fir_young', 'broadleaf', 'broadleaf_b', 'rock_l', 'beach_rock', 'rock_m', 'bush', 'stump', 'driftwood',
  'outcrop', 'gorse', 'hedge', 'wall', 'fallen_trunk'])

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))

/**
 * How much of a placement the nearer version draws at distance `d`, round the distance `at` where it ends: all of it
 * to the middle of the fade, then less and less. Pure, for the tests.
 */
export const nearWeight = (d: number, at: number, fade = FADE) => 1 - smooth((d - at) / (fade / 2))

/** The same for the next version: it fades in over the first half. One of the two is always whole. */
export const farWeight = (d: number, at: number, fade = FADE) => smooth((d - at) / (fade / 2) + 1)

/** The fraction of placements kept at distance `d` (thinning, Light level). */
export function keptFraction(d: number, farR: number, g: Pick<Graphics, 'thinFrom' | 'thinTo'>) {
  if (d <= g.thinFrom || g.thinTo >= 1 || farR <= g.thinFrom) return 1
  const t = Math.min(1, (d - g.thinFrom) / (farR - g.thinFrom))
  return 1 + (g.thinTo - 1) * t
}

/** Where a kind's versions end on a graphics level: [near, middle (the near end again without one), far]. */
export function drawDistances(
  draw: [number, number], g: Pick<Graphics, 'near' | 'mid' | 'far' | 'plants'>, midTo?: number,
): [number, number, number] {
  const near = draw[0] * g.near
  const mid = midTo === undefined ? near : Math.max(near + FADE, midTo * g.mid)
  const far = draw[1] * (draw[1] <= PLANT_FAR ? g.plants : g.far)
  return [near, mid, Math.max(mid + FADE, far)]
}

/**
 * Loads the far pictures' textures and makes their materials for the Scatter: one for all the kinds whose pictures are the same
 * size (their pictures the layers of one texture array), so they are one draw call (perf revamp phase 7). The fades and the
 * dither are added as to every scatter material.
 */
export async function impostorMaterials(file: ScatterFile, textures: WorldTextures, soft: boolean, island: Promise<IslandMap>) {
  const groups = new Map<string, [string, ImpostorSpec][]>()
  for (const [name, spec] of Object.entries(file.kinds)) {
    const i = spec.far.impostor
    if (!i) continue
    // `?pictures=apart` draws each kind by itself, to compare.
    const key = JSON.stringify([i.pixels, i.views, i.rows_deg, picturesApart() ? name : ''])
    groups.set(key, [...(groups.get(key) ?? []), [name, i]])
  }
  const out = new Map<string, Picture>()
  await Promise.all([...groups.values()].map(async (kinds) => {
    const specs = kinds.map(([, i]) => i)
    const [maps, normals, { uniforms }] = await Promise.all([
      textures.stack(specs.map((i) => i.map), true), textures.stack(specs.map((i) => i.normal), false), island,
    ])
    const material = impostorMaterial(specs, maps, normals, (shader) => {
      patchFade(shader)
      leafLight(shader)
      underHills(shader, uniforms)
    }, soft)
    material.name = `impostor_${kinds.map(([name]) => name).join('+')}`
    kinds.forEach(([name], layer) => out.set(name, { material, layer }))
  }))
  return out
}

const picturesApart = () => typeof location !== 'undefined' && new URLSearchParams(location.search).get('pictures') === 'apart'

export class Scatter {
  readonly group = new Group()
  private kinds: Kind[] = []
  private readonly pictures: Pictures[] = []
  private last = { x: Infinity, y: Infinity }
  /** The view the lists were made for; null: all round. */
  private view: View | null = null
  /** The ground's count of changes at the last update. */
  private seen = -1
  private readonly matrix = new Float32Array(16)
  /** Working room for `update`: a kind's placements in range, how far each is, and their order. */
  private readonly found: Int32Array
  private readonly away: Float32Array
  private readonly order: Int32Array
  private readonly bins = new Uint32Array(1300)
  private readonly standing: Standing
  private readonly fade: number
  private readonly ground: DrawnGround
  private graphics: Graphics = GRAPHICS.full
  instances = 0
  /** Near placements in the shadow lists (a debug figure). */
  shadowInstances = 0
  /**
   * Whether the shadow lists hold every placement that can shadow the box, wherever the camera looks: the sun's map is drawn
   * once and kept while the camera turns (worldShadow.ts). Otherwise only those whose shadow can fall in the view.
   */
  shadowAll = false
  /** Counts the changes of what the shadow lists hold (which placements, and where across the ground): the cached map is drawn again. */
  shadowChanges = 0
  private shadowSeen = NaN
  /** The shadow box the lists were made for. */
  private readonly lastBox = { x: NaN, y: NaN, z: NaN, half: NaN }

  constructor(file: ScatterFile, gltf: GLTF, impostors: Map<string, Picture>, island: IslandMap,
    standing: Standing, ground: DrawnGround, soft = true) {
    this.fade = soft ? FADE : PLAIN_FADE
    this.standing = standing
    this.ground = ground
    this.group.name = 'Scatter'
    const most = Math.max(0, ...Object.values(file.kinds).map((k) => k.placements.length))
    this.found = new Int32Array(most)
    this.away = new Float32Array(most)
    this.order = new Int32Array(most)
    let first = 0
    // The far pictures' meshes, one for each material, with room for all its kinds' placements.
    const rooms = new Map<MeshStandardMaterial, number>()
    for (const [name, spec] of Object.entries(file.kinds)) {
      const picture = impostors.get(name)
      if (picture) rooms.set(picture.material, (rooms.get(picture.material) ?? 0) + spec.placements.length)
    }
    const shared = new Map<MeshStandardMaterial, Pictures>()
    for (const [material, room] of rooms) {
      const geometry = impostorGeometry(room)
      const fade = geometry.getAttribute('instanceFade') as InstancedBufferAttribute
      const kind = geometry.getAttribute('instanceKind') as InstancedBufferAttribute
      fade.setUsage(DynamicDrawUsage)
      kind.setUsage(DynamicDrawUsage)
      const im = new InstancedMesh(geometry, material, room)
      im.instanceMatrix.setUsage(DynamicDrawUsage)
      im.count = 0
      im.visible = false
      im.frustumCulled = false
      im.castShadow = false
      // Always past the shadow box: nothing live falls on them.
      im.receiveShadow = false
      im.name = `Scatter:${material.name}`
      im.renderOrder = DRAW_ORDER.far
      this.group.add(im)
      const p: Pictures = { mesh: im, fades: fade.array as Float32Array, kinds: kind.array as Float32Array, count: 0 }
      shared.set(material, p)
      this.pictures.push(p)
    }
    for (const [name, spec] of Object.entries(file.kinds)) {
      const n = spec.placements.length
      const matrices = new Float32Array(n * 16)
      const xy = new Float32Array(n * 2)
      const rank = new Float32Array(n)
      const height = (spec.height ?? 12) * 1.1
      const crown = (spec.crown ?? 6) * 1.1
      const cells = new Map<number, number[]>()
      spec.placements.forEach((p, i) => {
        placementMatrix(p, matrices, i * 16)
        xy[i * 2] = p[0]
        xy[i * 2 + 1] = p[1]
        // The golden ratio's sequence spreads the kept ones evenly through the list (which is in no spatial order).
        rank[i] = (i * 0.6180339887498949) % 1
        const key = cellKey(Math.floor(p[0] / CELL), Math.floor(p[1] / CELL))
        let list = cells.get(key)
        if (!list) cells.set(key, (list = []))
        list.push(i)
      })
      const add = (v: Version, label: string, geometry: BufferGeometry, material: Material, receive: boolean, order: number) => {
        const fade = geometry.getAttribute('instanceFade') as InstancedBufferAttribute
        fade.setUsage(DynamicDrawUsage)
        const im = new InstancedMesh(geometry, material, n)
        im.instanceMatrix.setUsage(DynamicDrawUsage)
        im.count = 0
        im.visible = false
        im.frustumCulled = false
        // Shadows come from the shadow-only copies below.
        im.castShadow = false
        im.receiveShadow = receive
        im.name = `${label}:${material.name}`
        im.renderOrder = order
        v.meshes.push(im)
        v.fades.push(fade.array as Float32Array)
        this.group.add(im)
      }
      const version = (node: string, order: number): Version => {
        const v: Version = { meshes: [], fades: [] }
        gltf.scene.getObjectByName(node)?.traverse((o: Object3D) => {
          const m = o as Mesh
          if (!m.isMesh) return
          const material = m.material as MeshStandardMaterial
          setUpFoliage(material, island, soft)
          m.geometry.setAttribute('instanceFade', new InstancedBufferAttribute(new Float32Array(n).fill(1), 1))
          add(v, node, m.geometry, material, true, order)
        })
        return v
      }
      const near = version(spec.near.node, DRAW_ORDER.near)
      const mid = spec.mid ? version(spec.mid.node, DRAW_ORDER.mid) : null
      const picture = impostors.get(name)
      const p = picture ? shared.get(picture.material)! : null
      const far: Version = p ? { meshes: [p.mesh], fades: [p.fades], pictures: p, layer: picture!.layer } : version(spec.far.node ?? '', DRAW_ORDER.far)
      const shadowOf = (v: Version) => v.meshes.map((m) => {
        const s = new InstancedMesh(m.geometry, m.material, n)
        s.instanceMatrix.setUsage(DynamicDrawUsage)
        s.count = 0
        s.visible = false
        s.frustumCulled = false
        s.castShadow = true
        s.receiveShadow = false
        s.layers.set(STATIC_LAYER)
        s.name = `${m.name}:shadow`
        this.group.add(s)
        return s
      })
      const casts = SHADOWS.has(name)
      const shadow = casts ? shadowOf(mid ?? near) : []
      const shadowLight = !casts ? [] : mid ? shadow : shadowOf(far)
      this.kinds.push({ name, draw: spec.draw, midTo: spec.mid_to, near, mid, far, shadow, shadowLight, height, crown, matrices, xy, rank, cells, first })
      first += n
    }
  }

  /** Sets the graphics level (distances and thinning); the next update redraws. */
  setGraphics(g: Graphics) {
    this.graphics = g
    const light = g.level !== 'full'
    for (const k of this.kinds) {
      if (k.shadow !== k.shadowLight) for (const m of light ? k.shadow : k.shadowLight) m.visible = false
    }
    this.invalidate()
  }

  /** Makes the next update redraw wherever the camera is. */
  invalidate() {
    this.last = { x: Infinity, y: Infinity }
  }

  /**
   * Shows every version with at least one instance, so a warm-up render (World) makes each one's shader, textures
   * and buffers ready before it is first needed; `update(…, true)` puts the real lists back.
   */
  showAll() {
    for (const k of this.kinds) {
      for (const v of [k.near, ...(k.mid ? [k.mid] : []), k.far, { meshes: k.shadow }, { meshes: k.shadowLight }]) {
        for (const m of v.meshes) {
          m.count = Math.max(1, m.count)
          m.visible = true
          m.instanceMatrix.needsUpdate = true
        }
      }
    }
  }

  /**
   * Redraws the instance lists for a camera at build (x, y), if it has moved far enough; `shadow` is the sun's
   * shadow box (round the car), whose near trees get shadow-only copies. Instanced meshes are drawn whole, so
   * without the box every near tree within 60 m of the camera went through the shadow pass, most of them with
   * their shadow nowhere near the box.
   *
   * `view` is what the camera sees (viewOf, with its margin): what stands outside it is left out, for the same reason, and
   * so is a shadow that falls outside it. Null draws all round.
   */
  update(x: number, y: number, force = false, shadow?: ShadowBox, view: View | null = null) {
    const was = this.view
    // Still inside what the lists were made for: turned by less than the margin.
    const turned = was !== null && (view === null || was.x * view.x + was.y * view.y < Math.cos(TURN) || view.sin > was.sin + 0.02)
    const b = this.lastBox
    // The cached shadows' box moves only when the map is drawn again (with live shadows it follows the car every frame).
    const boxMoved = this.shadowAll && shadow !== undefined && (shadow.x !== b.x || shadow.y !== b.y || shadow.z !== b.z || shadow.half !== b.half)
    const stay = !force && !turned && this.ground.changes === this.seen && Math.hypot(x - this.last.x, y - this.last.y) < MOVE
    if (stay && !boxMoved) return
    if (stay) {
      // Only the shadow box moved: the lists are made again for it, but from where they were made last, so what is drawn
      // (and each fade's weight) stays as it was.
      x = this.last.x
      y = this.last.y
      view = was
    }
    if (shadow) {
      b.x = shadow.x
      b.y = shadow.y
      b.z = shadow.z
      b.half = shadow.half
    }
    this.last = { x, y }
    this.view = view
    this.seen = this.ground.changes
    const m = this.matrix
    const g = this.graphics
    let total = 0
    this.shadowInstances = 0
    // What the shadow lists hold, summed: which placements and where across the ground (not how high: the land under a far one
    // blends between levels as the camera moves, a few centimetres the cached map need not follow).
    let held = 0
    const shadowView = this.shadowAll ? null : view
    for (const p of this.pictures) p.count = 0
    for (const k of this.kinds) {
      const [nearR, midR, farR] = drawDistances(k.draw, g, k.midTo)
      // Inside a fade both versions draw, each its own share of the pixels (+ the nearer one, − the further one).
      const h = this.fade / 2
      const far2 = farR * farR
      let nNear = 0
      let nMid = 0
      let nFar = 0
      let nShadow = 0
      const shadowMeshes = g.level !== 'full' ? k.shadowLight : k.shadow
      const shadowArrays = shadow ? shadowMeshes.map((m) => m.instanceMatrix.array as Float32Array) : []
      const casts = shadowArrays.length > 0
      const nearArrays = k.near.meshes.map((m) => m.instanceMatrix.array as Float32Array)
      const midArrays = k.mid ? k.mid.meshes.map((m) => m.instanceMatrix.array as Float32Array) : []
      const farArrays = k.far.meshes.map((m) => m.instanceMatrix.array as Float32Array)
      // The far pictures go after the kinds before this one in their shared mesh.
      const pictures = k.far.pictures
      const farAt = pictures ? pictures.count : 0
      const c0x = Math.floor((x - farR) / CELL)
      const c1x = Math.floor((x + farR) / CELL)
      const c0y = Math.floor((y - farR) / CELL)
      const c1y = Math.floor((y + farR) / CELL)
      let nFound = 0
      for (let cx = c0x; cx <= c1x; cx++) {
        for (let cy = c0y; cy <= c1y; cy++) {
          const list = k.cells.get(cellKey(cx, cy))
          if (!list) continue
          for (const i of list) {
            const dx = k.xy[i * 2] - x
            const dy = k.xy[i * 2 + 1] - y
            const d2 = dx * dx + dy * dy
            if (d2 >= far2) continue
            const d = Math.sqrt(d2)
            if (d > g.thinFrom && k.rank[i] >= keptFraction(d, farR, g)) continue
            this.found[nFound] = i
            this.away[nFound++] = d
          }
        }
      }
      nearestFirst(this.away, nFound, this.order, this.bins)
      for (let n = 0; n < nFound; n++) {
        const i = this.found[this.order[n]]
        const d = this.away[this.order[n]]
        const dx = k.xy[i * 2] - x
        const dy = k.xy[i * 2 + 1] - y
        // The placement's scale (the matrix's up axis).
        const sc = k.matrices[i * 16 + 5]
        // The placement's height is the matrix's glTF y (build z).
        const shades = casts && d < SHADOW_REACH
          && (!shadowView || d <= ROUND + k.crown * sc || shadowInView(shadowView, shadow!, dx, dy, k.height * sc, k.crown * sc, MOVE))
          && inShadowBox(shadow!, k.xy[i * 2], k.xy[i * 2 + 1], k.matrices[i * 16 + 13], k.height * sc, k.crown * sc, SHADOW_MARGIN)
        const seen = !view || d <= ROUND + k.crown * sc || inView(view, dx, dy, k.crown * sc + MOVE)
        if (!shades && !seen) continue
        for (let e = 0; e < 16; e++) m[e] = k.matrices[i * 16 + e]
        // On the ground as it is drawn there (glTF y is build z).
        m[13] += standOff(this.standing, k.first + i, this.ground.levelAt(k.xy[i * 2], k.xy[i * 2 + 1]))
        if (shades) {
          for (const a of shadowArrays) a.set(m, nShadow * 16)
          nShadow++
          held += (k.first + i + 1) * 0.6180339887498949 + m[12] * 1.37 + m[14] * 0.71
        }
        if (!seen) continue
        if (d < nearR + h) {
          for (const a of nearArrays) a.set(m, nNear * 16)
          const w = nearWeight(d, nearR, this.fade)
          for (const f of k.near.fades) f[nNear] = w
          nNear++
        }
        if (k.mid && d > nearR - h && d < midR + h) {
          for (const a of midArrays) a.set(m, nMid * 16)
          const w = d < nearR ? -farWeight(d, nearR, this.fade) : nearWeight(d, midR, this.fade)
          for (const f of k.mid.fades) f[nMid] = w
          nMid++
        }
        if (d > midR - h) {
          for (const a of farArrays) a.set(m, (farAt + nFar) * 16)
          const w = -farWeight(d, midR, this.fade)
          for (const f of k.far.fades) f[farAt + nFar] = w
          if (pictures) pictures.kinds[farAt + nFar] = k.far.layer!
          nFar++
        }
      }
      if (pictures) pictures.count += nFar
      for (const [v, count] of [[k.near, nNear], [k.mid, nMid], [k.far, nFar]] as const) {
        if (!v || v.pictures) continue
        for (const m of v.meshes) {
          m.count = count
          m.visible = count > 0
          if (count) {
            m.instanceMatrix.clearUpdateRanges()
            m.instanceMatrix.addUpdateRange(0, count * 16)
            m.instanceMatrix.needsUpdate = true
            const fade = m.geometry.getAttribute('instanceFade') as InstancedBufferAttribute
            fade.clearUpdateRanges()
            fade.addUpdateRange(0, count)
            fade.needsUpdate = true
          }
        }
      }
      for (const m of shadowMeshes) {
        m.count = nShadow
        m.visible = nShadow > 0
        if (nShadow) {
          m.instanceMatrix.clearUpdateRanges()
          m.instanceMatrix.addUpdateRange(0, nShadow * 16)
          m.instanceMatrix.needsUpdate = true
        }
      }
      total += nNear + nMid + nFar
      this.shadowInstances += nShadow
      held += nShadow * (7.3 + k.first)
    }
    this.instances = total
    for (const p of this.pictures) {
      const m = p.mesh
      m.count = p.count
      m.visible = p.count > 0
      if (!p.count) continue
      m.instanceMatrix.clearUpdateRanges()
      m.instanceMatrix.addUpdateRange(0, p.count * 16)
      m.instanceMatrix.needsUpdate = true
      for (const name of ['instanceFade', 'instanceKind']) {
        const a = m.geometry.getAttribute(name) as InstancedBufferAttribute
        a.clearUpdateRanges()
        a.addUpdateRange(0, p.count)
        a.needsUpdate = true
      }
    }
    if (held !== this.shadowSeen) {
      this.shadowSeen = held
      this.shadowChanges++
    }
  }
}

/**
 * The scatter's shader additions (every scatter material is drawn only by these instanced meshes):
 *
 * - **Dither:** `instanceFade` w > 0 keeps the pixels whose 4x4 Bayer threshold is under w (a version fading out), w < 0
 *   those at or over 1 + w (one fading in). Cut-out leaves with alpha to coverage scale their coverage by |w| instead
 *   (finer than a pixel, where the canvas is multisampled).
 * - **Leaves at a distance** (cut-out foliage): each mip level of the leaf texture averages the alpha, so past a few
 *   tens of metres fewer and fewer texels clear the 0.5 cut and the canopy thins to speckles. The alpha is scaled up
 *   by a quarter per mip level, after Ben Golus, "Anti-aliased Alpha Test: The Esoteric Alpha To Coverage" (2017).
 * - **Crowns** (trees and the bush): the leaves' normals are the crown's own round shape (world/wb/impostor.py), so
 *   they hold for both sides of a leaf: three's turning of a back face's normal is undone. Their live shadow is a light one
 *   (`crownShade`).
 */
function patchShader(shader: WebGLProgramParametersWithUniforms, cutOut: boolean, crown: boolean) {
  patchFade(shader)
  shader.vertexShader = replace(shader.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>\nvFade = instanceFade;')
  // Nothing grows inside the car (cabinCut.ts): a branch or a fern the car drives through is cut away in the cabin.
  // Only while a camera inside the car draws (cabinPlants): elsewhere the test is skipped on a uniform's word.
  shader.uniforms.cabinToCar = cabinToCar
  shader.uniforms.cabinPlants = cabinPlants
  shader.vertexShader = replace(shader.vertexShader, '#include <project_vertex>', `#include <project_vertex>
vCabin = vec3( 0.0, - 10.0, 0.0 );
if ( cabinPlants > 0.5 ) {
  vec4 cabinAt = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  cabinAt = instanceMatrix * cabinAt;
#endif
  vCabin = ( cabinToCar * modelMatrix * cabinAt ).xyz;
}`)
  shader.vertexShader = replace(shader.vertexShader, 'varying float vFade;', 'varying float vFade;\nuniform mat4 cabinToCar;\nuniform float cabinPlants;\nvarying vec3 vCabin;')
  let fragment = replace(shader.fragmentShader, 'varying float vFade;', `varying float vFade;\nvarying vec3 vCabin;\n${CABIN_GLSL}`)
  fragment = replace(fragment, '#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif ( inCabin( vCabin ) ) discard;')
  if (crown) {
    fragment = replace(fragment, '#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\nnormal = nonPerturbedNormal = normalize(vNormal);')
    fragment = replace(fragment, '#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${CROWN_SHADE}`)
    // The chunk as it is now: at night the headlamps' beams are in it (headlampBeam.ts).
    fragment = replace(fragment, '#include <lights_fragment_begin>', crownLights(ShaderChunk.lights_fragment_begin))
  }
  if (cutOut) {
    fragment = replace(
      fragment,
      '#include <map_fragment>',
      `#include <map_fragment>
#ifdef USE_MAP
{
  vec2 texel = vMapUv * vec2(textureSize(map, 0));
  vec2 dx = dFdx(texel);
  vec2 dy = dFdy(texel);
  float mip = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
  diffuseColor.a *= 1.0 + mip * 0.25;
}
#endif`,
    )
  }
  shader.fragmentShader = fragment
}

/**
 * How much of the live shadow falls on a crown (nearly all of it is its own): less than half round the car, and none by the edge
 * of the shadow map. Trees past that edge and their pictures have none, so with the whole of it a light green tree turned nearly
 * black as the car came within 30 m; without any the near ones look flat.
 */
const CROWN_SHADE = `#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
float crownShade( const in vec4 at ) {
  vec2 off = abs( at.xy / at.w - 0.5 ) * 2.0;
  return 0.45 * ( 1.0 - smoothstep( 0.5, 0.95, max( off.x, off.y ) ) );
}
#endif`
/** three.js's lights with that in the sun's shadow. */
export function crownLights(chunk: string) {
  const sun = 'getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity'
  return replace(chunk, sun, `${sun} * crownShade( vDirectionalShadowCoord[ i ] )`)
}

/**
 * Light on leaves: less gloss than three's 4 % (a canopy's leaves point every way, and a sheet of glare turned the
 * sunny side chalky), and the sun shining through from behind, yellower.
 */
function leafLight(shader: { fragmentShader: string }) {
  const f = replace(shader.fragmentShader, '#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
void leafDirect(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
  RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  float d = dot(geometryNormal, directLight.direction);
  float around = saturate((d + 0.6) / 1.6) - saturate(d);
  float behind = pow(saturate(-dot(geometryViewDir, directLight.direction)), 4.0);
  reflectedLight.directDiffuse += directLight.color * material.diffuseContribution * vec3(1.15, 1.1, 0.45) * RECIPROCAL_PI * (max(around, 0.0) * 0.55 + behind * 0.6);
}
#undef RE_Direct
#define RE_Direct leafDirect`)
  shader.fragmentShader = replace(f, '#include <lights_physical_fragment>', `#include <lights_physical_fragment>
material.specularColor *= 0.3;
material.specularColorBlended *= 0.3;
material.specularF90 *= 0.3;`)
}

/** The fade's part of the above, for every scatter material, the pictures included (they set vFade themselves). */
function patchFade(shader: { vertexShader: string; fragmentShader: string }) {
  shader.vertexShader = replace(shader.vertexShader, '#include <common>',
    '#include <common>\nattribute float instanceFade;\nvarying float vFade;')
  let fragment = replace(
    shader.fragmentShader,
    '#include <common>',
    `#include <common>
varying float vFade;
float bayer4(vec2 p) {
  ivec2 i = ivec2(mod(p, 4.0));
  int a = i.x & 1, b = i.y & 1, c = (i.x >> 1) & 1, d = (i.y >> 1) & 1;
  int v = a * 8 + b * 12 - 16 * a * b + c * 2 + d * 3 - 4 * c * d;
  return (float(v) + 0.5) / 16.0;
}`,
  )
  fragment = replace(
    fragment,
    '#include <clipping_planes_fragment>',
    `#include <clipping_planes_fragment>
#ifndef ALPHA_TO_COVERAGE
{
  float b = bayer4(gl_FragCoord.xy);
  if (vFade > 0.0 ? b >= vFade : b < 1.0 + vFade) discard;
}
#endif`,
  )
  // Leaves on a multisampled canvas fade through their coverage instead: a dither inside each pixel, so a tree in
  // the fade does not show the 4x4 pattern. Every version's coverage fills the same samples first, which is why one
  // of the two must always be whole: two halves would leave the tree half see-through.
  fragment = replace(
    fragment,
    '#include <alphatest_fragment>',
    `#include <alphatest_fragment>
#ifdef ALPHA_TO_COVERAGE
diffuseColor.a *= abs(vFade);
#endif`,
  )
  shader.fragmentShader = fragment
}

/**
 * The 4x4 Bayer matrix's rank (0-15) at pixel (x, y), neighbours far apart (0 8 2 10 / 12 4 14 6 / ...): the
 * shader's bit arithmetic in plain numbers, for the tests.
 */
export function bayer4(x: number, y: number) {
  const ix = ((x % 4) + 4) % 4
  const iy = ((y % 4) + 4) % 4
  const a = ix & 1, b = iy & 1, c = (ix >> 1) & 1, d = (iy >> 1) & 1
  return a * 8 + b * 12 - 16 * a * b + c * 2 + d * 3 - 4 * c * d
}

/**
 * Foliage cut out by its alpha (as exported: MASK at 0.5, double-sided). Plants and rocks take the baked shadow of
 * the place they grow at; a tree's leaves would read its own, so trees and bushes take the hills' alone.
 */
function setUpFoliage(material: MeshStandardMaterial, island: IslandMap, soft: boolean) {
  if (material.userData.wbReady) return
  material.userData.wbReady = true
  const cutOut = material.alphaTest > 0
  if (cutOut) {
    material.transparent = false
    // Alpha to coverage softens the cut edges where the canvas is multisampled (graphics.ts, softLeaves).
    material.alphaToCoverage = soft
  }
  const crown = cutOut && material.userData.crown === true
  const low = !material.vertexColors
  material.onBeforeCompile = (shader) => {
    patchShader(shader, cutOut, crown)
    if (cutOut) leafLight(shader)
    if (low) island.shade(shader, true)
    else underHills(shader, island.uniforms)
  }
  material.customProgramCacheKey = () => `scatter-${cutOut ? 1 : 0}-${crown ? 1 : 0}-${low ? 1 : 0}`
}
