import {
  BufferAttribute, CustomBlending, DynamicDrawUsage, Group, InstancedBufferGeometry, InstancedInterleavedBuffer,
  InstancedBufferAttribute, InterleavedBufferAttribute, Mesh, MeshStandardMaterial, ShaderMaterial, SrcColorFactor, ZeroFactor, type IUniform,
} from 'three'
import { WORLD_URL } from './worldData.ts'
import { worldFetch } from './worldFetch.ts'
import { replace } from './shaderPatch.ts'
import { LAYERS } from './worldGround.ts'
import { inView, type View } from './worldScatter.ts'
import type { IslandMap } from './worldIsland.ts'

/**
 * Loose stones on and beside the roads (world/wb/stones.py places them, one by one): a centimetre to a few across, half sunk,
 * drawn only. All of them are one instanced mesh of a few triangles, bent another way for each stone, and one more of
 * flat shades on the ground: where each touches it, and away from the sun. No shadow map is fine enough for them.
 *
 * Their file comes after the first view. Small ones are drawn near the camera only, shrinking away to nothing at the distance
 * where they would be less than a pixel.
 */

export interface StonesSpec {
  file: string
  count: number
  stride: number
  chunk_m: number
  least_m: number
  grow: number
  kinds: string[]
  /** [west, south, lowest z, first stone, how many], build axes; each chunk's stones from the largest to the smallest. */
  chunks: [number, number, number, number, number][]
}

/**
 * A stone is drawn to `per` of its radii from the camera, at most `most` m; room for `room` of them (where more lie about, only the
 * larger ones). The list is made again when the camera has moved `move` m.
 */
export const REACH = { full: { per: 2400, most: 70, room: 14000, move: 1 }, light: { per: 1000, most: 30, room: 2600, move: 2 } }

/** Every stone, unpacked: place (glTF axes) and radius, and look (turn, kind * 32 + brightness, lean east, lean north + 128). */
export function unpack(spec: StonesSpec, bytes: Uint8Array) {
  if (bytes.length !== spec.count * spec.stride) throw new Error(`${spec.file}: ${bytes.length} bytes, not ${spec.count} stones`)
  const at = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const place = new Float32Array(spec.count * 4)
  const look = new Uint8Array(spec.count * 4)
  const radius = Float32Array.from({ length: 256 }, (_, i) => spec.least_m * spec.grow ** i)
  for (const [west, south, low, first, count] of spec.chunks) {
    for (let i = first; i < first + count; i++) {
      const k = i * spec.stride
      place[i * 4] = west + (at.getUint16(k, true) / 65535) * spec.chunk_m
      place[i * 4 + 1] = low + at.getUint16(k + 4, true) / 1000
      place[i * 4 + 2] = -(south + (at.getUint16(k + 2, true) / 65535) * spec.chunk_m)
      place[i * 4 + 3] = radius[bytes[k + 6]]
      look[i * 4] = bytes[k + 7]
      look[i * 4 + 1] = bytes[k + 8]
      look[i * 4 + 2] = (bytes[k + 9] + 128) & 255
      look[i * 4 + 3] = (bytes[k + 10] + 128) & 255
    }
  }
  return { place, look }
}

/** How many of a chunk's stones (from `first`, the largest first) can be seen from `d` m. */
export function seen(place: Float32Array, first: number, count: number, d: number, per: number, most: number) {
  if (d >= most) return 0
  const least = d / per
  let lo = 0, hi = count
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (place[(first + mid) * 4 + 3] > least) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** The stone: a ring in the ground, a smaller one above it, a broken top (wb/stones.py RINGS has the same). */
function shape() {
  const rings = [[7, 1, -0.22, 0], [5, 0.72, 0.5, 0.3]]
  const at: number[] = []
  for (const [n, r, y, t] of rings) for (let k = 0; k < n; k++) at.push(r * Math.cos(t + (2 * Math.PI * k) / n), y, -r * Math.sin(t + (2 * Math.PI * k) / n))
  const index: number[] = []
  let i = 0, j = 0
  while (i < 7 || j < 5) {
    if (j === 5 || (i < 7 && (i + 1) / 7 <= (j + 1) / 5)) { index.push(i % 7, (i + 1) % 7, 7 + (j % 5)); i++ }
    else { index.push(i % 7, 7 + ((j + 1) % 5), 7 + (j % 5)); j++ }
  }
  index.push(7, 8, 9, 7, 9, 10, 7, 10, 11)
  return { at: new Float32Array(at), index }
}

export class Stones {
  readonly group = new Group()
  private readonly spec: StonesSpec
  private readonly reach: typeof REACH.full
  /** The chunks in view and how far off each is, for one pass of update(). */
  private readonly near: { chunk: number[]; off: number[] } = { chunk: [], off: [] }
  private readonly meshes: Mesh<InstancedBufferGeometry>[]
  private readonly places: InstancedInterleavedBuffer
  private readonly looks: InstancedBufferAttribute
  private readonly limit: { value: number[] }
  private data: { place: Float32Array; look: Uint8Array } | null = null
  private last = { x: Infinity, y: Infinity }
  private view: View | null = null
  private asked = false
  private gone = false
  count = 0

  constructor(spec: StonesSpec, ground: Record<string, IUniform>, island: IslandMap, full: boolean) {
    this.spec = spec
    this.reach = full ? REACH.full : REACH.light
    this.group.name = 'Stones'
    this.places = new InstancedInterleavedBuffer(new Float32Array(this.reach.room * 4), 4, 1)
    this.places.setUsage(DynamicDrawUsage)
    this.looks = new InstancedBufferAttribute(new Uint8Array(this.reach.room * 4), 4, true)
    this.looks.setUsage(DynamicDrawUsage)
    const limit = this.limit = { value: [this.reach.per, this.reach.most] }
    const { at, index } = shape()
    const flat = new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1])
    const stone = this.mesh('stones', at, index, stoneMaterial(ground, island, limit, full))
    const shade = this.mesh('stones:shade', flat, [0, 2, 1, 0, 3, 2], shadeMaterial(ground, limit))
    stone.receiveShadow = true
    // After the ground and before the stones, which stand out of it.
    shade.renderOrder = 1
    stone.renderOrder = 2
    this.meshes = [stone, shade]
    this.group.add(stone, shade)
  }

  private mesh(name: string, at: Float32Array, index: number[], material: MeshStandardMaterial | ShaderMaterial) {
    const g = new InstancedBufferGeometry()
    g.setAttribute('position', new BufferAttribute(at, 3))
    g.setAttribute('normal', new BufferAttribute(Float32Array.from(at, (_, i) => (i % 3 === 1 ? 1 : 0)), 3))
    g.setAttribute('stone', new InterleavedBufferAttribute(this.places, 4, 0))
    g.setAttribute('look', this.looks)
    g.setIndex(index)
    g.instanceCount = 0
    const m = new Mesh(g, material)
    m.name = name
    m.frustumCulled = false
    m.visible = false
    return m
  }

  private async load() {
    const r = await worldFetch(WORLD_URL + this.spec.file)
    if (!r.ok) throw new Error(`${this.spec.file}: ${r.status}`)
    const data = unpack(this.spec, new Uint8Array(await r.arrayBuffer()))
    if (!this.gone) this.data = data
    this.last = { x: Infinity, y: Infinity }
  }

  /** For a camera at build (x, y); `view`: what it sees (viewOf), null for all round. */
  update(x: number, y: number, view: View | null) {
    if (!this.asked) {
      this.asked = true
      this.load().catch((e) => console.warn('No loose stones on the roads:', e))
    }
    if (!this.data) return
    const was = this.view
    const turned = was !== null && (view === null || was.x * view.x + was.y * view.y < 0.97 || view.sin > was.sin + 0.02)
    const { most, room, move } = this.reach
    if (!turned && Math.hypot(x - this.last.x, y - this.last.y) < move) return
    this.last = { x, y }
    this.view = view
    const { place, look } = this.data
    const { chunks, chunk_m: size } = this.spec
    const { chunk, off } = this.near
    chunk.length = off.length = 0
    for (let c = 0; c < chunks.length; c++) {
      const [west, south] = chunks[c]
      const dx = Math.max(west - x, 0, x - west - size), dy = Math.max(south - y, 0, y - south - size)
      const d = Math.hypot(dx, dy)
      if (d >= most + move) continue
      if (view && d > 2 && !inView(view, west + size / 2 - x, south + size / 2 - y, size * 0.71 + move)) continue
      chunk.push(c)
      // A little nearer than it is: it may come this close before the next pass.
      off.push(Math.max(d - move, 2))
    }
    const places = this.places.array as Float32Array, looks = this.looks.array as Uint8Array
    let { per } = this.reach
    let n = 0
    const fill = () => {
      n = 0
      for (let i = 0; i < chunk.length; i++) {
        const [, , , first, count] = chunks[chunk[i]]
        const end = first + seen(place, first, count, off[i], per, most)
        for (let j = first; j < end; j++) {
          const k = j * 4
          const dx = place[k] - x, dy = -place[k + 2] - y
          const far = Math.min(place[k + 3] * per, most) + move
          if (dx * dx + dy * dy > far * far || (view && !inView(view, dx, dy, 1 + move))) continue
          if (n === room) return false
          for (let c = 0; c < 4; c++) {
            places[n * 4 + c] = place[k + c]
            looks[n * 4 + c] = look[k + c]
          }
          n++
        }
      }
      return true
    }
    while (!fill()) per *= 0.9
    this.limit.value[0] = per
    this.count = n
    for (const b of [this.places, this.looks]) {
      b.clearUpdateRanges()
      b.addUpdateRange(0, n * 4)
      b.needsUpdate = n > 0
    }
    for (const m of this.meshes) {
      m.geometry.instanceCount = n
      m.visible = n > 0
    }
  }

  dispose() {
    this.gone = true
    for (const m of this.meshes) {
      m.geometry.dispose()
      ;(m.material as MeshStandardMaterial).dispose()
    }
  }
}

const COMMON = /* glsl */ `
attribute vec4 stone;   // its place, its radius
attribute vec4 look;    // turn, kind and brightness, lean east and north
uniform vec2 stoneLimit;
float stoneSize( float d ) {
  float most = min( stone.w * stoneLimit.x, stoneLimit.y );
  return stone.w * smoothstep( most, most * 0.72, d );
}
// The ground's normal under it.
vec3 stoneUp() {
  vec2 e = ( look.zw * 255.0 - 128.0 ) / 127.0;
  return vec3( e.x, sqrt( max( 1.0 - dot( e, e ), 0.04 ) ), - e.y );
}`

function stoneMaterial(ground: Record<string, IUniform>, island: IslandMap, limit: IUniform, full: boolean) {
  const material = new MeshStandardMaterial({ roughness: 0.93, metalness: 0, flatShading: true })
  material.name = 'WB_stones_game'
  material.onBeforeCompile = (shader) => {
    island.shade(shader)
    shader.uniforms.stoneLimit = limit
    shader.uniforms.gMean = ground.gMean
    shader.uniforms.gColour = ground.gColour
    shader.vertexShader = replace(replace(shader.vertexShader, '#include <common>', `#include <common>
${COMMON}
uniform vec3 gMean[ ${LAYERS.length} ];
varying vec3 vStone;
varying vec4 vPart;`), '#include <begin_vertex>', `
vec3 transformed;
{
  float turn = look.x * 6.2831853;
  float k = floor( look.y * 255.0 / 32.0 + 0.01 ), bright = fract( look.y * 255.0 / 32.0 );
  // Each corner pushed its own way by this stone's own numbers.
  vec3 own = fract( stone.xzx * vec3( 7.13, 11.71, 3.37 ) + look.x * vec3( 3.1, 5.7, 9.3 ) );
  vec3 push = sin( ( position * 4.7 + position.zxy * 8.3 + own ) * 6.2831853 );
  vec3 p = position * ( 1.0 + 0.24 * push ) * vec3( 1.0, 0.72 + 0.55 * own.y, 0.68 + 0.4 * own.z );
  float c = cos( turn ), s = sin( turn );
  p.xz = mat2( c, s, - s, c ) * p.xz;
  vec3 up = stoneUp();
  p.y -= ( up.x * p.x + up.z * p.z ) / up.y;
  float size = stoneSize( length( ( modelViewMatrix * vec4( stone.xyz, 1.0 ) ).xyz ) );
  transformed = stone.xyz + p * size;
  vPart = vec4( p / 1.2 + own * 5.0, position.y * 1.3 + 0.29 );
  vec3 made = k < 0.5 ? gMean[ ${LAYERS.indexOf('gravel')} ] * 1.2 : k < 1.5 ? mix( gMean[ ${LAYERS.indexOf('soil')} ], gMean[ ${LAYERS.indexOf('rock')} ], 0.4 ) * 1.2
    : k < 2.5 ? gMean[ ${LAYERS.indexOf('scree')} ] * 1.12 : k < 3.5 ? gMean[ ${LAYERS.indexOf('worn')} ] : gMean[ ${LAYERS.indexOf('scree')} ] * vec3( 0.6, 0.78, 0.4 );
  made *= 0.62 + 0.75 * bright;
  vStone = made * mix( vec3( 1.06, 1.0, 0.9 ), vec3( 0.95, 1.0, 1.06 ), own.x );
}`)
    shader.fragmentShader = replace(replace(shader.fragmentShader, '#include <common>', `#include <common>
precision highp sampler2DArray;
uniform sampler2DArray gColour;
uniform vec3 gMean[ ${LAYERS.length} ];
varying vec3 vStone;
varying vec4 vPart;`), '#include <map_fragment>', `
diffuseColor.rgb = vStone;
${full ? `{
  // The grain of rock on it, near by.
  vec3 grain = texture( gColour, vec3( vPart.xz * 0.11 + vPart.y * 0.07, ${LAYERS.indexOf('rock')}.0 ) ).rgb;
  diffuseColor.rgb *= mix( 1.0, clamp( dot( grain, vec3( 0.333 ) ) / dot( gMean[ ${LAYERS.indexOf('rock')} ], vec3( 0.333 ) ), 0.4, 1.8 ), 0.7 );
}` : ''}
// Soil clings to its foot, where little sky comes.
float foot = smoothstep( 0.75, 0.05, vPart.w );
diffuseColor.rgb = mix( diffuseColor.rgb, gMean[ ${LAYERS.indexOf('soil')} ] * 0.8, foot * 0.6 ) * ( 1.0 - 0.3 * foot );`)
  }
  material.customProgramCacheKey = () => `stones-${full}`
  return material
}

/** The shade a stone puts on the ground: close round its foot, and a short one away from the sun. */
function shadeMaterial(ground: Record<string, IUniform>, limit: IUniform) {
  const material = new ShaderMaterial({
    uniforms: { stoneLimit: limit, gSun: ground.gSun },
    vertexShader: /* glsl */ `
${COMMON}
uniform vec3 gSun;
varying vec4 vAt;   // along the shade and across it in radii, its length, how strong
void main() {
  vec3 up = stoneUp();
  float d = length( ( modelViewMatrix * vec4( stone.xyz, 1.0 ) ).xyz );
  float size = stoneSize( d );
  vec2 away = - normalize( gSun.xz );
  float long_ = 0.62 * length( gSun.xz ) / gSun.y;
  vec2 at = vec2( position.x < 0.0 ? - 1.5 : 1.5 + long_, position.z * 1.5 );
  vAt = vec4( at, long_, size / stone.w * smoothstep( stoneLimit.y * 0.6, stoneLimit.y * 0.3, d ) );
  vec2 q = ( away * at.x + vec2( - away.y, away.x ) * at.y ) * size;
  vec3 p = stone.xyz + vec3( q.x, 0.003 + d * 0.0006 - ( up.x * q.x + up.z * q.y ) / up.y, q.y );
  gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );
}`,
    fragmentShader: /* glsl */ `
varying vec4 vAt;
void main() {
  float round_ = smoothstep( 1.45, 0.7, length( vAt.xy ) );
  vec2 q = vec2( vAt.x - clamp( vAt.x, 0.0, vAt.z ), vAt.y );
  float cast_ = smoothstep( 1.1, 0.55, length( q ) );
  float shade = 1.0 - ( 1.0 - 0.3 * round_ ) * ( 1.0 - 0.42 * cast_ );
  gl_FragColor = vec4( vec3( 1.0 - shade * vAt.w ), 1.0 );
}`,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    blending: CustomBlending, blendSrc: ZeroFactor, blendDst: SrcColorFactor,
  })
  material.name = 'WB_stones_shade'
  return material
}
