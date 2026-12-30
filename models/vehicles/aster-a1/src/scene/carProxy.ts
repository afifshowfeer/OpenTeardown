import {
  BatchedMesh,
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  FloatType,
  Matrix3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RGBAFormat,
  Vector2,
  Vector3,
  type Camera,
  type Material,
  type Object3D,
} from 'three'
import { GLASS_FRAGMENT } from '@openteardown/core/glass'
import { SHADOW_LAYER } from './worldScatter.ts'
import { replace } from './shaderPatch.ts'

/**
 * The car as a handful of draws for the cameras outside it (docs/WORLD_REVAMP.md, phase 1). The model is some 580
 * meshes with a material each, because every part can be picked, lit and moved; a chase camera shows it as one solid
 * thing. So the same triangles are copied once into a few `BatchedMesh`es (one draw call each):
 *
 * - everything solid, coloured from a palette of the car's materials by a number on each vertex;
 * - the parts under the bonnet and inside the shell, the same way, drawn only where a camera could see them (orbit);
 * - the glass and fluids, sorted back to front;
 * - the shadow casters, on the shadow layer, thinned to a 2.5 cm grid (a shadow map texel is 3 to 6 cm).
 *
 * The parts that do not move are one piece; each node a poser moves (wheels, knuckles, springs, the steering wheel...)
 * is a piece of its own that takes that node's matrix every frame, so the copy follows the simulation exactly.
 * Nothing about the real model changes. It sits on a layer of its own (`REAL_LAYER`), the copy on `PROXY_LAYER`, and
 * each camera picks one (`seeProxy`): picture in picture can show the copy in one window and the real parts in the
 * other without switching anything over. Pointer picking still works on the real parts.
 *
 * The palette is a little texture, a row of texels per colour, rather than shader constants: a phone's graphics chip is
 * only sure to have room for 256 of those, and 64 colours took 192 (CAR_REVAMP.md 8.4).
 *
 * Meshes whose vertices are moved (the anti-roll bar and the twist beam) are not copied: `live` ones are drawn as
 * they are for every camera.
 */

/**
 * Dirt on the outside of the car, 0 to 1: dust, mud (sim/effects.ts, world revamp phase 7). Shared by every copy's outer
 * material; the inside parts stay clean.
 */
export const carDirt = { value: new Vector2() }

/**
 * Where dirt lies, in the car's frame (glTF axes: y up from the ground, z forward; wheel centres at ±0.765, 0.31, ±1.275):
 * dust up to a ragged line from the sills to the door bottoms, thicker behind each wheel; mud in splashes, low down and
 * on the wheels. A fragment shader piece; `vCarAt` is the car-frame position and `vCarOwn` the piece's own (a wheel's
 * spots turn with it).
 */
const DIRT_FRAGMENT = /* glsl */ `
{
  vec3 at = vCarAt;
  float n = carNoise( vCarOwn * 7.0 ) * 0.6 + carNoise( vCarOwn * 23.0 ) * 0.4;
  float fine = carNoise( vCarOwn * 61.0 );
  float dz = min( abs( at.z - 1.275 ), abs( at.z + 1.275 ) );
  float wheel = step( 0.55, abs( at.x ) ) * ( 1.0 - smoothstep( 0.34, 0.37, length( vec2( dz, at.y - 0.31 ) ) ) );
  // Behind a wheel the spray reaches higher.
  float behind = max( smoothstep( 0.9, 0.3, abs( at.z + 1.275 + 0.45 ) ), smoothstep( 0.9, 0.3, abs( at.z - 1.275 + 0.45 ) ) * 0.6 );
  float line = mix( 0.22, 0.62, carDirt.x ) + 0.12 * behind + ( n - 0.5 ) * 0.2;
  float dust = ( 1.0 - smoothstep( line - 0.2, line, at.y ) ) * carDirt.x;
  float mudLine = 0.12 + 0.42 * carDirt.y + 0.15 * behind + ( n - 0.5 ) * 0.3;
  float spots = smoothstep( 0.62 - 0.35 * carDirt.y, 0.75 - 0.3 * carDirt.y, fine * 0.55 + n * 0.45 );
  float mud = ( 1.0 - smoothstep( mudLine - 0.06, mudLine, at.y ) ) * spots * carDirt.y;
  dust = max( dust, wheel * carDirt.x * 0.85 );
  mud = max( mud, wheel * carDirt.y * ( 0.45 + 0.5 * fine ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.40, 0.34, 0.26 ) * ( 0.85 + 0.3 * n ), dust * 0.8 );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.10, 0.072, 0.048 ), min( 1.0, mud * 1.1 ) );
  carDirtAmount = max( dust * 0.9, mud );
}`

/** The copy that is standing in for the car now, for whoever draws the scene (World.tsx): see `leaveOut`. */
export const drawnCar: { now: CarProxy | null } = { now: null }

export const PROXY_LAYER = 2
export const REAL_LAYER = 3

/** Colours in the palette: its texture's width. */
const MAX_SLOTS = 128
/** The palette's rows: colour and opacity; glow; roughness, metalness and clear coat. */
const COLOUR = 0
const GLOW = 1
const SURFACE = 2

/**
 * The grid the cabin's parts are thinned to on every level, m (CAR_REVAMP.md phase 9). Seen only through the glass, from 3 m
 * at the nearest (orbit) and 5 m behind (chase), a pixel there is 4 to 7 mm across: the stitching, the switches and the
 * lettering are under one, and the cabin's triangles can be spent where they show in the explorer. Phase 11's sewn seats
 * and smoother dashboard and doors put their channels and seams 4 mm apart: 9 mm keeps their shapes and the budget.
 */
const CABIN_GRID = 0.015

/**
 * The grid the seats are thinned to (phase 11): their sewn covers are many small faces over large, softly curved shapes, which
 * a 2 cm grid keeps from outside; the channels and stitching it loses are under a pixel there.
 */
const SEAT_GRID = 0.025
const SEATS = /^Int_(FrontSeats|RearSeat)/
const isSeat = (mesh: Mesh) => SEATS.test(mesh.name) || SEATS.test(mesh.parent?.name ?? '')

/** The grid the shadow casters are thinned to, m. */
const SHADOW_GRID = 0.025

/** Makes a camera draw the copy (true) or the real parts (false). */
export function seeProxy(camera: Camera, proxy: boolean) {
  if (proxy) {
    camera.layers.enable(PROXY_LAYER)
    camera.layers.disable(REAL_LAYER)
  } else {
    camera.layers.enable(REAL_LAYER)
    camera.layers.disable(PROXY_LAYER)
  }
}

/** Takes both layers off a camera again (the view has closed and the model is back on the default layer). */
export function seeNeither(camera: Camera) {
  camera.layers.disable(REAL_LAYER)
  camera.layers.disable(PROXY_LAYER)
}

/** A piece that moves as one: a node some poser moves, or the rest of the car (`node` null). */
export interface Piece {
  node: Object3D | null
  /** The piece its node hangs from, and the still part of the way between them (its parent's frame in that piece's). */
  parent: number
  offset: Matrix4
  /** The node's frame in the root's, at rest and now. */
  rest: Matrix4
  now: Matrix4
}

/**
 * Splits the model into pieces, parents before children: piece 0 is everything still, then one for each moving node.
 * `pieceOf` gives the piece a node belongs to. Call it with the model at rest.
 */
export function splitPieces(root: Object3D, moving: ReadonlySet<Object3D>) {
  root.updateMatrixWorld(true)
  const toRoot = root.matrixWorld.clone().invert()
  const still: Piece = { node: null, parent: -1, offset: new Matrix4(), rest: new Matrix4(), now: new Matrix4() }
  const pieces = [still]
  const pieceOf = new Map<Object3D, number>()
  const walk = (o: Object3D, inside: number) => {
    let at = inside
    if (moving.has(o) && o !== root) {
      const parentFrame = toRoot.clone().multiply(o.parent!.matrixWorld)
      const rest = toRoot.clone().multiply(o.matrixWorld)
      pieces.push({ node: o, parent: inside, offset: pieces[inside].rest.clone().invert().multiply(parentFrame), rest, now: rest.clone() })
      at = pieces.length - 1
    }
    pieceOf.set(o, at)
    for (const c of o.children) walk(c, at)
  }
  walk(root, 0)
  return { pieces, pieceOf }
}

const local = new Matrix4()

/** Works out where every piece is now, from its node's own position, turn and scale. Allocates nothing. */
export function movePieces(pieces: Piece[]) {
  for (let i = 1; i < pieces.length; i++) {
    const p = pieces[i]
    const o = p.node!
    local.compose(o.position, o.quaternion, o.scale)
    p.now.multiplyMatrices(pieces[p.parent].now, p.offset).multiply(local)
  }
}

/** Joins meshes into one geometry: positions, normals and a palette number per vertex, each moved by its matrix. */
export function joinMeshes(list: { geometry: BufferGeometry; matrix: Matrix4; slot: number }[]) {
  let vertices = 0
  let indices = 0
  for (const { geometry } of list) {
    const n = geometry.getAttribute('position').count
    vertices += n
    indices += geometry.index ? geometry.index.count : n
  }
  const position = new Float32Array(vertices * 3)
  const normal = new Float32Array(vertices * 3)
  const slots = new Uint8Array(vertices)
  const index = new Uint32Array(indices)
  const v = new Vector3()
  const normalMatrix = new Matrix3()
  let at = 0
  let i = 0
  for (const { geometry, matrix, slot } of list) {
    const p = geometry.getAttribute('position')
    const n = geometry.getAttribute('normal')
    normalMatrix.getNormalMatrix(matrix)
    // A mirrored part's triangles wind the other way round.
    const flip = matrix.determinant() < 0
    for (let k = 0; k < p.count; k++) {
      v.fromBufferAttribute(p, k).applyMatrix4(matrix).toArray(position, (at + k) * 3)
      if (n) v.fromBufferAttribute(n, k).applyMatrix3(normalMatrix).normalize().toArray(normal, (at + k) * 3)
    }
    slots.fill(slot, at, at + p.count)
    const count = geometry.index ? geometry.index.count : p.count
    const get = (k: number) => at + (geometry.index ? geometry.index.getX(k) : k)
    for (let k = 0; k < count; k += 3) {
      index[i++] = get(k)
      index[i++] = get(flip ? k + 2 : k + 1)
      index[i++] = get(flip ? k + 1 : k + 2)
    }
    at += p.count
  }
  const out = new BufferGeometry()
  out.setAttribute('position', new BufferAttribute(position, 3))
  out.setAttribute('normal', new BufferAttribute(normal, 3))
  out.setAttribute('slot', new BufferAttribute(slots, 1))
  out.setIndex(new BufferAttribute(index, 1))
  return out
}

/**
 * Thins a geometry: vertices in the same `cell` m cube become one (their mean), and triangles that collapse or repeat
 * go. For the shadow map the positions alone are kept; with `look`, vertices also have to share their colour and face
 * roughly the same way to become one, so edges and panel gaps stay crisp, and normals and palette numbers are kept.
 */
export function thin(geometry: BufferGeometry, cell: number, look = false) {
  const p = geometry.getAttribute('position')
  const n = look ? geometry.getAttribute('normal') : null
  const slot = look ? geometry.getAttribute('slot') : null
  const index = geometry.index!
  const cells = new Map<number, number>()
  const sum: number[] = []
  const facing: number[] = []
  const slots: number[] = []
  const count: number[] = []
  const of = new Uint32Array(p.count)
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k), y = p.getY(k), z = p.getZ(k)
    // One number for the cube (4096 a side, so up to 16 m at 4 mm) and, with `look`, the colour and the facing.
    let key = ((Math.floor(x / cell) + 2048) * 4096 + Math.floor(y / cell) + 2048) * 4096 + Math.floor(z / cell) + 2048
    if (n && slot) {
      const way = (Math.round(n.getX(k) * 1.4) + 1) * 9 + (Math.round(n.getY(k) * 1.4) + 1) * 3 + Math.round(n.getZ(k) * 1.4) + 1
      key = (key * 27 + way) * MAX_SLOTS + slot.getX(k)
    }
    let c = cells.get(key)
    if (c === undefined) {
      cells.set(key, (c = count.length))
      sum.push(0, 0, 0)
      facing.push(0, 0, 0)
      slots.push(slot ? slot.getX(k) : 0)
      count.push(0)
    }
    sum[c * 3] += x
    sum[c * 3 + 1] += y
    sum[c * 3 + 2] += z
    if (n) {
      facing[c * 3] += n.getX(k)
      facing[c * 3 + 1] += n.getY(k)
      facing[c * 3 + 2] += n.getZ(k)
    }
    count[c]++
    of[k] = c
  }
  const kept: number[] = []
  // One number for a triangle's three corners, in order (exact to 200,000 of them: no one piece comes near).
  const seen = new Set<number>()
  const corners = count.length
  for (let k = 0; k < index.count; k += 3) {
    const a = of[index.getX(k)], b = of[index.getX(k + 1)], c = of[index.getX(k + 2)]
    if (a === b || b === c || a === c) continue
    // Both sides are drawn, so a triangle and its back are the same.
    const low = Math.min(a, b, c), high = Math.max(a, b, c)
    const key = (low * corners + a + b + c - low - high) * corners + high
    if (seen.has(key)) continue
    seen.add(key)
    kept.push(a, b, c)
  }
  const out = new BufferGeometry()
  out.setAttribute('position', new BufferAttribute(Float32Array.from(sum, (s, k) => s / count[Math.floor(k / 3)]), 3))
  if (look) {
    out.setAttribute('normal', new BufferAttribute(Float32Array.from(facing, (f, k) => {
      const c = k - (k % 3)
      return f / (Math.hypot(facing[c], facing[c + 1], facing[c + 2]) || 1)
    }), 3))
    out.setAttribute('slot', new BufferAttribute(Uint8Array.from(slots), 1))
  }
  out.setIndex(new BufferAttribute(Uint32Array.from(kept), 1))
  return out
}

/** A colour of the car: which material it copies, and whether that material's glow is followed while driving. */
interface Slot {
  material: MeshStandardMaterial
  /** Glow and opacity as the model has them (the live material's may be a tint or a ghost's). */
  emissive: [number, number, number]
  opacity: number
  /** Its clear coat, likewise. */
  coat: number
  live: boolean
}

export interface CarProxyOptions {
  root: Object3D
  /** Every node a poser moves. */
  moving: ReadonlySet<Object3D>
  /** Meshes whose vertices are moved: left as they are, drawn by every camera. */
  live: ReadonlySet<Mesh>
  /** Materials whose glow changes while driving, with what they glow together with: one palette colour for each such group. */
  glowing: ReadonlyMap<Material, string>
  /** Whether a mesh sits where a camera outside the car can never see it (under the bonnet, inside the shell). */
  inside: (mesh: Mesh) => boolean
  /** Whether a mesh is only ever seen through the glass (the cabin): it is thinned to `CABIN_GRID` on every level. */
  cabin?: (mesh: Mesh) => boolean
}

export class CarProxy {
  /** The copy's meshes, once `build` has run. */
  readonly meshes: Mesh[] = []
  private readonly root: Object3D
  private readonly pieces: Piece[]
  private readonly parts: { mesh: Mesh; piece: number; matrix: Matrix4; slot: number; inside: boolean; clear: boolean; cabin: boolean; seat: boolean }[] = []
  private readonly live: Mesh[]
  private readonly slots: Slot[] = []
  /** The palette the shaders read: `MAX_SLOTS` across, a row each for colour, glow and surface. */
  private readonly numbers = new Float32Array(MAX_SLOTS * 3 * 4)
  private readonly palette = new DataTexture(this.numbers, MAX_SLOTS, 3, RGBAFormat, FloatType)
  private readonly batches: { mesh: BatchedMesh; pieces: number[] }[] = []
  private insideMeshes: Mesh[] = []
  private casters: BatchedMesh | null = null
  /** What the solid parts are thinned to, m. */
  private grid = 0
  private on = false
  /** The model's own children, while they are left out, and what stands there instead. */
  private own: Object3D[] | null = null
  private readonly left: Object3D[] = []

  /** Reads the model as it stands: call it before anything has moved or tinted a part. */
  constructor({ root, moving, live, glowing, inside, cabin = () => false }: CarProxyOptions) {
    this.root = root
    const { pieces, pieceOf } = splitPieces(root, moving)
    this.pieces = pieces
    this.live = [...live]
    const toRoot = root.matrixWorld.clone().invert()
    const named = new Map<string, number>()
    root.traverse((o) => {
      const mesh = o as Mesh
      if (!mesh.isMesh || live.has(mesh)) return
      const material = mesh.material as MeshStandardMaterial
      const group = glowing.get(material)
      const glows = group !== undefined
      // A material the explorer paints apart from others of its name (a contrast roof) keeps a colour of its own.
      const name = material.userData.paintGroup ? `${material.name} (${material.userData.paintGroup})` : material.name
      const key = glows ? `${group}: ${name}` : name
      let slot = named.get(key)
      if (slot === undefined) {
        slot = this.slots.length
        if (slot >= MAX_SLOTS) throw new Error(`The car has more than ${MAX_SLOTS} colours`)
        const e = material.emissive
        const k = material.emissiveIntensity
        this.slots.push({ material, emissive: [e.r * k, e.g * k, e.b * k], opacity: material.opacity,
          coat: (material as Partial<MeshPhysicalMaterial>).clearcoat ?? 0, live: glows })
        named.set(key, slot)
      }
      const piece = pieceOf.get(mesh)!
      const matrix = pieces[piece].rest.clone().invert().multiply(toRoot).multiply(mesh.matrixWorld)
      const inCabin = cabin(mesh)
      this.parts.push({ mesh, piece, matrix, slot, inside: inside(mesh), clear: material.transparent, cabin: inCabin, seat: inCabin && isSeat(mesh) })
    })
  }

  /**
   * Makes the copy (once), with a shadow from `casters`, and adds it to `parent` (the car's pose group). `light` leaves the clear
   * coat out, and the solid parts are thinned to `grid` m (Graphics.car: 8 mm is under a pixel from the chase camera).
   */
  build(parent: Object3D, casters: ReadonlySet<Mesh>, light = false, grid = 0) {
    if (this.meshes.length) return
    this.grid = grid
    drawnCar.now = this
    const solid = this.material(false, light, true)
    const solidInside = this.material(false, light)
    const clear = this.material(true, light)
    const pick = (inside: boolean, see: boolean) => this.parts.filter((p) => p.inside === inside && p.clear === see)
    const outer = this.batch('Car_Solid', pick(false, false), solid, true, grid)
    const inner = this.batch('Car_Inside', pick(true, false), solidInside, true, grid)
    const glass = this.batch('Car_Glass', pick(false, true), clear, false)
    const fluids = this.batch('Car_InsideFluids', pick(true, true), clear, false)
    this.insideMeshes = [inner, fluids].filter((m) => m !== null)
    for (const m of [glass, fluids]) if (m) m.sortObjects = true
    // A material of its own: the casters have no normals, and sharing `solid` made three draw that flat-shaded too.
    const shadow = new MeshBasicMaterial({ name: 'Car_Shadow', side: 2 })
    this.casters = this.batch('Car_Shadow', this.parts.filter((p) => casters.has(p.mesh)), shadow, true, SHADOW_GRID)
    if (this.casters) {
      this.casters.layers.set(SHADOW_LAYER)
      this.casters.castShadow = true
    }
    for (const m of [outer, inner, glass, fluids, this.casters]) {
      if (!m) continue
      m.visible = false
      this.meshes.push(m)
      parent.add(m)
    }
    this.refresh()
  }

  /** The solid parts anew, thinned to a coarser `grid` (the graphics level went down in the drive); a finer one waits for the next drive. */
  thinTo(grid: number) {
    if (!this.meshes.length || grid <= this.grid) return
    this.grid = grid
    for (const [name, inside] of [['Car_Solid', false], ['Car_Inside', true]] as const) {
      const was = this.meshes.find((m) => m.name === name) as BatchedMesh | undefined
      if (!was) continue
      const mesh = this.batch(name, this.parts.filter((p) => p.inside === inside && !p.clear), was.material as Material, true, grid)!
      mesh.visible = was.visible
      was.parent?.add(mesh)
      this.meshes[this.meshes.indexOf(was)] = mesh
      this.insideMeshes = this.insideMeshes.map((m) => (m === was ? mesh : m))
      this.batches.splice(this.batches.findIndex((b) => b.mesh === was), 1)
      was.removeFromParent()
      was.dispose()
    }
  }

  private batch(name: string, parts: CarProxy['parts'], material: Material, join: boolean, grid = 0) {
    if (!parts.length) return null
    // One geometry per piece; the glass keeps a geometry per pane, so panes can be sorted. A piece's cabin parts are a
    // geometry of their own, thinned more, its seats another, thinned more again (the shadow's grid is coarser still, and the
    // glass is never thinned).
    const coarse = join && grid !== SHADOW_GRID
    const groups = new Map<number | Mesh | string, CarProxy['parts']>()
    for (const p of parts) {
      const key = !join ? p.mesh : coarse && p.cabin ? `${p.seat ? 'seat' : 'cabin'} ${p.piece}` : p.piece
      groups.set(key, [...(groups.get(key) ?? []), p])
    }
    const made = [...groups.values()].map((g) => {
      const joined = joinMeshes(g.map((p) => ({ geometry: p.mesh.geometry, matrix: p.matrix, slot: p.slot })))
      const cell = coarse && g[0].cabin ? Math.max(grid, g[0].seat ? SEAT_GRID : CABIN_GRID) : grid
      return { piece: g[0].piece, geometry: cell ? thin(joined, cell, grid !== SHADOW_GRID) : joined }
    }).filter((g) => g.geometry.index!.count > 0)
    const total = (f: (g: BufferGeometry) => number) => made.reduce((n, g) => n + f(g.geometry), 0)
    const mesh = new BatchedMesh(made.length, total((g) => g.getAttribute('position').count), total((g) => g.index!.count), material)
    const pieces = made.map(({ piece, geometry }) => {
      mesh.addInstance(mesh.addGeometry(geometry))
      geometry.dispose()
      return piece
    })
    mesh.name = name
    mesh.perObjectFrustumCulled = false
    mesh.sortObjects = false
    mesh.frustumCulled = false
    mesh.matrixAutoUpdate = false
    mesh.layers.set(PROXY_LAYER)
    mesh.raycast = () => {}
    this.batches.push({ mesh, pieces })
    return mesh
  }

  /**
   * The car's materials as one: three's own physical material, its numbers read from the palette by vertex. The clear
   * coat is a second layer of reflections; on the Light level (phones) the paint is made smoother instead, which looks
   * near enough and costs nothing. Glass has no coat.
   */
  private material(clear: boolean, light: boolean, dirty = false) {
    // Double-sided like the model's own.
    const look = { name: clear ? 'Car_Clear' : 'Car_Solid', side: 2 as const, transparent: clear, depthWrite: !clear }
    const coated = !clear && !light
    const material = coated ? new MeshPhysicalMaterial({ ...look, clearcoat: 1, clearcoatRoughness: 0.03 }) : new MeshStandardMaterial(look)
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { carPalette: { value: this.palette }, carDirt })
      shader.vertexShader = replace(replace(shader.vertexShader, '#include <common>', `#include <common>
attribute float slot;
uniform highp sampler2D carPalette;
varying vec4 vCarColour;
varying vec3 vCarGlow;
varying vec3 vCarSurface;
varying vec3 vCarAt;
varying vec3 vCarOwn;`), '#include <begin_vertex>', `#include <begin_vertex>
vCarOwn = transformed;
vCarAt = transformed;
#ifdef USE_BATCHING
vCarAt = ( batchingMatrix * vec4( transformed, 1.0 ) ).xyz;
#endif
{
  int s = int( slot + 0.5 );
  vCarColour = texelFetch( carPalette, ivec2( s, ${COLOUR} ), 0 );
  vCarGlow = texelFetch( carPalette, ivec2( s, ${GLOW} ), 0 ).rgb;
  vCarSurface = texelFetch( carPalette, ivec2( s, ${SURFACE} ), 0 ).rgb;
}`)
      let f = replace(shader.fragmentShader, '#include <common>', `#include <common>
varying vec4 vCarColour;
varying vec3 vCarGlow;
varying vec3 vCarSurface;
varying vec3 vCarAt;
varying vec3 vCarOwn;
uniform vec2 carDirt;
float carDirtAmount = 0.0;
float carHash( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
float carNoise( vec3 p ) {
  vec3 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( carHash( i ), carHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( carHash( i + vec3( 0, 1, 0 ) ), carHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( carHash( i + vec3( 0, 0, 1 ) ), carHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( carHash( i + vec3( 0, 1, 1 ) ), carHash( i + 1.0 ), f.x ), f.y ), f.z );
}`)
      f = replace(f, '#include <color_fragment>', `#include <color_fragment>\ndiffuseColor = vCarColour;\n${dirty ? 'if ( carDirt.x + carDirt.y > 0.001 ) ' + DIRT_FRAGMENT : ''}`)
      f = replace(f, '#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor = mix( ${coated ? 'vCarSurface.x' : 'mix( vCarSurface.x, 0.14, vCarSurface.z )'}, 0.92, carDirtAmount );`)
      f = replace(f, '#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vCarSurface.y * ( 1.0 - carDirtAmount );')
      f = replace(f, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = vCarGlow;')
      if (coated) f = replace(f, '#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat = vCarSurface.z * ( 1.0 - carDirtAmount );')
      if (clear) f = replace(f, '#include <opaque_fragment>', `${GLASS_FRAGMENT}\n#include <opaque_fragment>`)
      shader.fragmentShader = f
    }
    material.customProgramCacheKey = () => `car-proxy-${clear ? 'clear' : coated ? 'coated' : 'plain'}${dirty ? '-dirty' : ''}`
    return material
  }

  /** The palette from the model's materials as they are now (the explorer may have repainted some). */
  private refresh() {
    this.slots.forEach((s, i) => {
      const m = s.material
      this.put(i, COLOUR, m.color.r, m.color.g, m.color.b, s.opacity)
      const k = m.emissiveIntensity
      if (s.live) this.put(i, GLOW, m.emissive.r * k, m.emissive.g * k, m.emissive.b * k, 0)
      else this.put(i, GLOW, s.emissive[0], s.emissive[1], s.emissive[2], 0)
      this.put(i, SURFACE, m.roughness, m.metalness, s.coat, 0)
    })
  }

  /** Writes one texel of the palette, which goes to the graphics card again only when something in it changed. */
  private put(slot: number, row: number, x: number, y: number, z: number, w: number) {
    const n = this.numbers
    const at = (row * MAX_SLOTS + slot) * 4
    x = Math.fround(x); y = Math.fround(y); z = Math.fround(z); w = Math.fround(w)
    if (n[at] === x && n[at + 1] === y && n[at + 2] === z && n[at + 3] === w) return
    n[at] = x; n[at + 1] = y; n[at + 2] = z; n[at + 3] = w
    this.palette.needsUpdate = true
  }

  /** Puts the real parts on their own layer (true) or back on the default one; `live` meshes stay where they are. */
  layer(own: boolean) {
    for (const p of this.parts) p.mesh.layers.set(own ? REAL_LAYER : 0)
  }

  /**
   * Once a frame after the posers: whether any window shows the copy (`shown`), whether it casts the car's shadow,
   * and whether the parts inside the shell are wanted. Follows every piece; allocates nothing.
   */
  update(shown: boolean, casts: boolean, inside: boolean) {
    this.on = shown || casts
    const visible = this.root.visible
    for (const m of this.meshes) m.visible = shown && visible
    for (const m of this.insideMeshes) m.visible = shown && visible && inside
    if (this.casters) this.casters.visible = casts && visible
    if (!this.on) return
    this.refresh()
    movePieces(this.pieces)
    for (const { mesh, pieces } of this.batches) {
      if (!mesh.visible) continue
      for (let i = 0; i < pieces.length; i++) mesh.setMatrixAt(i, this.pieces[pieces[i]].now)
      mesh.matrix.copy(this.root.matrix)
      mesh.matrixWorldNeedsUpdate = true
    }
  }

  /**
   * While no window shows the real parts, their world matrices (some 360 nodes, several times a frame) need not
   * follow: only the root's own and the live meshes' are kept. `wake` brings them all up to date, for the pointer.
   */
  sleep(asleep: boolean) {
    const root = this.root as Object3D & { updateMatrixWorld: Object3D['updateMatrixWorld'] }
    if (asleep === Object.hasOwn(root, 'updateMatrixWorld')) return
    if (!asleep) {
      delete (root as Partial<Object3D>).updateMatrixWorld
      root.updateMatrixWorld(true)
      return
    }
    root.updateMatrixWorld = () => {
      root.updateWorldMatrix(false, false)
      for (const m of this.live) m.updateWorldMatrix(true, false)
    }
  }

  /**
   * Just before the scene is drawn while no window shows the real parts: they are taken out of the tree, all but the live
   * meshes, and `putBack` puts them in again just after. three.js otherwise visits every one, twice a frame (the picture and
   * the shadows), only to find it on a layer that is not drawn: 2 to 3 ms on a phone.
   */
  leaveOut() {
    if (this.own || !Object.hasOwn(this.root, 'updateMatrixWorld')) return
    this.left.length = 0
    for (const m of this.live) {
      let shown = true
      for (let o = m.parent; o && o !== this.root; o = o.parent) shown &&= o.visible
      if (shown) this.left.push(m)
    }
    this.own = this.root.children
    this.root.children = this.left
  }

  putBack() {
    if (!this.own) return
    this.root.children = this.own
    this.own = null
  }

  wake() {
    if (Object.hasOwn(this.root, 'updateMatrixWorld')) Object.getPrototypeOf(this.root).updateMatrixWorld.call(this.root, true)
  }

  dispose() {
    this.putBack()
    if (drawnCar.now === this) drawnCar.now = null
    this.sleep(false)
    this.layer(false)
    for (const m of this.meshes) {
      m.removeFromParent()
      ;(m as BatchedMesh).dispose()
      ;(m.material as Material).dispose()
    }
    this.meshes.length = 0
    this.palette.dispose()
    this.batches.length = 0
    this.insideMeshes = []
    this.casters = null
  }
}
