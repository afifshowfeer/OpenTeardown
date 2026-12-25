import {
  BufferAttribute, DataTexture, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh,
  MeshLambertMaterial, NearestFilter, RedIntegerFormat, UnsignedShortType, Vector2, Vector4, type IUniform, type Vector3,
} from 'three'
import { inflateAsync, unpackHeights } from '@openteardown/drive/world/terrainPng.ts'
import { replace } from './shaderPatch.ts'
import { GRASS_LOOK } from './worldGround.ts'
import { WORLD_URL } from './worldData.ts'
import { worldFetch } from './worldFetch.ts'
import type { IslandMap } from './worldIsland.ts'

/**
 * Grass, blade by blade, round the camera: one instanced draw of tufts and one of wild flowers, whose places never
 * leave the graphics chip.
 *
 * - **Where:** each tuft has a fixed place in a square that repeats over the whole island; the shader draws the copy
 *   nearest the camera, so a tuft stands still while the camera moves and turns up again on the other side once it is
 *   out of sight. Squares of growing size lie over each other: thick near by, thinner further off, each thinning out
 *   to nothing (tufts shrink away one by one) before its edge.
 * - **What grows there:** the island map's green says how much, cover.png how tall, with how many flowers and how much
 *   heather (world/wb/cover.py); colour and dry patches come from the ground shader's own function (GRASS_LOOK), so
 *   the blades fade into the ground they stand on. The height is read from height.bin on the drawn triangles.
 * - **Moving:** gusts travel over the land with the wind; wheels press it flat along their tracks (GrassTrail), and
 *   under the car it stays below the floor, and lies low all round it while a system camera looks at its parts.
 */

/** Metres between the points a wheel track is remembered by. */
const STEP = 0.8
/** Half the wheelbase and track (as challenges.ts CAR), m. */
const AXLE = 1.275
const WHEEL = 0.765

/**
 * Where the wheels have pressed the grass: a list of points, the front axle first, then the rear, then where the rear
 * one has been. Each holds the left and right wheel's place (island x, z) and how flat it still is there (1 to 0).
 * Pure arithmetic; nothing is allocated after the start.
 */
export class GrassTrail {
  readonly points: Vector4[]
  readonly worn: Float32Array
  private readonly past: { x: number; y: number; c: number; s: number }[]
  private used = 0

  constructor(count: number) {
    this.points = Array.from({ length: count }, () => new Vector4())
    this.worn = new Float32Array(count)
    this.past = Array.from({ length: count - 2 }, () => ({ x: 0, y: 0, c: 1, s: 0 }))
  }

  /** The car's place (build axes), compass heading, and whether it stands on the ground. */
  update(x: number, y: number, heading: number, down: boolean) {
    const s = Math.sin(heading)
    const c = Math.cos(heading)
    const rx = x - s * AXLE
    const ry = y - c * AXLE
    const last = this.past[0]
    const moved = this.used ? Math.hypot(rx - last.x, ry - last.y) : Infinity
    if (moved > 4) this.used = 0 // put somewhere else
    if (moved >= STEP) {
      const next = this.past.pop()!
      next.x = rx
      next.y = ry
      next.c = c
      next.s = s
      this.past.unshift(next)
      this.used = Math.min(this.used + 1, this.past.length)
    }
    const on = down ? 1 : 0
    this.set(0, x + s * AXLE, y + c * AXLE, c, s, on)
    this.set(1, rx, ry, c, s, on)
    const length = STEP * (this.past.length - 1)
    let gone = 0
    let px = rx
    let py = ry
    for (let i = 0; i < this.past.length; i++) {
      if (i >= this.used) {
        // Nothing here yet: a point of no length.
        this.points[i + 2].copy(this.points[i + 1])
        this.worn[i + 2] = 0
        continue
      }
      const p = this.past[i]
      gone += Math.hypot(p.x - px, p.y - py)
      px = p.x
      py = p.y
      this.set(i + 2, p.x, p.y, p.c, p.s, on * Math.max(0, 1 - gone / length))
    }
  }

  private set(i: number, x: number, y: number, c: number, s: number, worn: number) {
    // Left is west of north: (−cos, sin) in build axes; the island's z is −y.
    this.points[i].set(x - c * WHEEL, -(y + s * WHEEL), x + c * WHEEL, -(y - s * WHEEL))
    this.worn[i] = worn
  }
}

/** The copy of a tuft nearest `centre` on one axis: `at` (0 to 1) in a square of `size` m. The shader's arithmetic. */
export const wrapped = (at: number, centre: number, size: number) => (at + Math.floor(centre / size - at + 0.5)) * size

/**
 * A level's grass: how many tufts (and clumps of flowers) in each square and the squares' sides, m; how many blades a
 * tuft has, and how many points of wheel track there are.
 */
export interface GrassSpec {
  squares: [count: number, side: number][]
  flowers: [count: number, side: number][]
  trail: number
  blades: number
}

/** The land's heights as the shader reads them: height.bin unpacked. */
async function heightTexture() {
  const [head, bytes] = await Promise.all([
    worldFetch(`${WORLD_URL}height.json`).then((r) => r.json() as Promise<{ origin: [number, number]; size: [number, number]; min: number; step: number }>),
    worldFetch(`${WORLD_URL}height.bin`).then((r) => r.arrayBuffer()).then((b) => inflateAsync(new Uint8Array(b))),
  ])
  const t = new DataTexture(unpackHeights(bytes, head.size[0], head.size[1]), head.size[0], head.size[1], RedIntegerFormat, UnsignedShortType)
  t.internalFormat = 'R16UI'
  t.unpackAlignment = 2
  t.minFilter = t.magFilter = NearestFilter
  t.generateMipmaps = false
  t.needsUpdate = true
  return { texture: t, place: new Vector4(head.origin[0], head.origin[1], head.min, head.step) }
}

/** One tuft: `blades` blades of five points. x: side (−1, 1, 0 at the tip); y: 0 at the root to 1; z: which blade. */
function tuft(blades: number) {
  const at: number[] = []
  const index: number[] = []
  for (let b = 0; b < blades; b++) {
    const k = b * 5
    at.push(-1, 0, b, 1, 0, b, -1, 0.5, b, 1, 0.5, b, 0, 1, b)
    index.push(k, k + 1, k + 3, k, k + 3, k + 2, k + 2, k + 3, k + 4)
  }
  return { at, index }
}

/** Three flowers: a stem (as a blade) and five petals (x, y: the petal's corner; z: 10 + which flower). */
function clump() {
  const at: number[] = []
  const index: number[] = []
  for (let f = 0; f < 3; f++) {
    const stem = at.length / 3
    at.push(-1, 0, f, 1, 0, f, 0, 1, f)
    index.push(stem, stem + 1, stem + 2)
    const k = stem + 3
    at.push(0, 0, f + 10)
    for (let p = 0; p < 5; p++) {
      for (const side of [-0.47, 0.47]) {
        const a = ((p + side) / 5) * Math.PI * 2
        at.push(Math.cos(a), Math.sin(a), f + 10)
      }
      index.push(k, k + 1 + p * 2, k + 2 + p * 2)
    }
  }
  return { at, index }
}

function geometry(part: { at: number[]; index: number[] }, squares: [number, number][], room: number) {
  const g = new InstancedBufferGeometry()
  const shape = new BufferAttribute(new Float32Array(part.at), 3)
  g.setAttribute('position', shape)
  // Worked out in the shader; three shades a mesh without any flat.
  g.setAttribute('normal', shape)
  g.setIndex(part.index)
  const n = squares.reduce((sum, [count]) => sum + count, 0)
  const place = new Float32Array(n * 4)
  const square = new Float32Array(n * 2)
  let state = 11
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
  let i = 0
  for (const [count, side] of squares) {
    const jitter = 0.6 / Math.sqrt(count)
    for (let k = 0; k < count; k++, i++) {
      // Evenly spread, and shifted a little so that no rows show.
      place[i * 4] = (k * 0.7548776662466927 + random() * jitter) % 1
      place[i * 4 + 1] = (k * 0.5698402909980532 + random() * jitter) % 1
      place[i * 4 + 2] = random()
      place[i * 4 + 3] = random()
      square[i * 2] = side
      square[i * 2 + 1] = Math.min(0.5, (side / Math.sqrt(count)) * room)
    }
  }
  g.setAttribute('grassPlace', new InstancedBufferAttribute(place, 4))
  g.setAttribute('grassSquare', new InstancedBufferAttribute(square, 2))
  g.instanceCount = n
  return g
}

export class Grass {
  readonly group = new Group()
  private readonly uniforms: Record<string, IUniform>
  private trail: GrassTrail
  private meshes: Mesh[] = []
  private materials: MeshLambertMaterial[] = []
  private readonly eye = new Vector4()
  private readonly ahead = new Vector2()
  private readonly car = new Vector4()
  private readonly low = { value: 0 }
  private readonly heights: DataTexture
  private readonly island: IslandMap
  private spec: GrassSpec | null = null

  private constructor(heights: { texture: DataTexture; place: Vector4 }, ground: Record<string, IUniform>, island: IslandMap, spec: GrassSpec) {
    this.group.name = 'Grass'
    this.heights = heights.texture
    this.island = island
    this.trail = new GrassTrail(spec.trail)
    this.uniforms = {
      gNoise: ground.gNoise,
      gMean: ground.gMean,
      heightMap: { value: heights.texture },
      heightPlace: { value: heights.place },
      grassEye: { value: this.eye },
      grassAhead: { value: this.ahead },
      grassCar: { value: this.car },
      grassLow: this.low,
      grassTrail: { value: this.trail.points },
      grassWorn: { value: this.trail.worn },
    }
    this.setSpec(spec)
  }

  static async load(ground: Record<string, IUniform>, island: IslandMap, spec: GrassSpec) {
    return new Grass(await heightTexture(), ground, island, spec)
  }

  /** The graphics level's grass (graphics.ts). */
  setSpec(spec: GrassSpec) {
    if (spec === this.spec) return
    this.clear()
    this.spec = spec
    this.trail = new GrassTrail(spec.trail)
    this.uniforms.grassTrail.value = this.trail.points
    this.uniforms.grassWorn.value = this.trail.worn
    for (const flowers of [false, true]) {
      const mesh = new Mesh(
        geometry(flowers ? clump() : tuft(spec.blades), flowers ? spec.flowers : spec.squares, flowers ? 0.9 : 1.0),
        this.material(flowers, spec))
      mesh.name = flowers ? 'Wild flowers' : 'Grass blades'
      mesh.frustumCulled = false
      mesh.receiveShadow = true
      this.meshes.push(mesh)
      this.group.add(mesh)
    }
  }

  private material(flowers: boolean, spec: GrassSpec) {
    const material = new MeshLambertMaterial({ side: DoubleSide })
    material.name = flowers ? 'WB_flowers_game' : 'WB_grass_game'
    material.onBeforeCompile = (shader) => {
      this.island.shade(shader)
      Object.assign(shader.uniforms, this.uniforms)
      let v = replace(shader.vertexShader, '#include <common>', `#include <common>
#define TRAIL ${spec.trail}
${flowers ? '#define FLOWERS' : ''}
${VERTEX_HEAD}`)
      v = replace(v, 'void main() {', `${GRASS_LOOK}\n${VERTEX}\nvoid main() {\ngrass();`)
      v = replace(v, '#include <beginnormal_vertex>', 'vec3 objectNormal = gNormal;')
      shader.vertexShader = replace(v, '#include <begin_vertex>', 'vec3 transformed = gPos;')
      let f = replace(shader.fragmentShader, '#include <common>', '#include <common>\nvarying vec4 vBlade;')
      f = replace(f, '#include <color_fragment>', 'diffuseColor.rgb = vBlade.rgb;')
      // The same light on both sides of a blade, and the sun shining through it from behind.
      f = replace(f, '#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
      f = replace(f, '#include <lights_lambert_pars_fragment>', `#include <lights_lambert_pars_fragment>
void bladeDirect(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
  RE_Direct_Lambert(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  float behind = pow(saturate(-dot(geometryViewDir, directLight.direction)), 3.0);
  reflectedLight.directDiffuse += directLight.color * material.diffuseColor * vec3(1.25, 1.15, 0.5) * RECIPROCAL_PI * behind * vBlade.a;
}
#undef RE_Direct
#define RE_Direct bladeDirect`)
      shader.fragmentShader = f
    }
    material.customProgramCacheKey = () => `grass-${flowers}-${spec.trail}`
    this.materials.push(material)
    return material
  }

  /**
   * One frame: the camera in the island's axes (x, y up, z), the way it looks, the car (build axes, compass heading),
   * whether the car stands on the ground, the time, s, and whether the grass round the car is to lie low.
   */
  update(eye: Vector3, look: Vector3, car: { x: number; y: number; heading: number }, down: boolean, time: number, low: boolean) {
    this.low.value = low ? 1 : 0
    this.eye.set(eye.x, eye.y, eye.z, time % 10000)
    this.ahead.set(look.x, look.z)
    this.car.set(car.x, -car.y, Math.sin(car.heading), Math.cos(car.heading))
    this.trail.update(car.x, car.y, car.heading, down)
  }

  private clear() {
    for (const m of this.meshes) {
      this.group.remove(m)
      m.geometry.dispose()
    }
    for (const m of this.materials) m.dispose()
    this.meshes = []
    this.materials = []
  }

  dispose() {
    this.clear()
    this.heights.dispose()
  }
}

const VERTEX_HEAD = /* glsl */ `
precision highp usampler2D;
attribute vec4 grassPlace;      // place in its square (0 to 1), rank, turn
attribute vec2 grassSquare;     // the square's side and how far the tuft spreads, m
uniform usampler2D heightMap;
uniform vec4 heightPlace;       // build x and y of its first point, lowest height, step
uniform sampler2D islandMap;
uniform sampler2D groundMap;
uniform sampler2D coverMap;
uniform sampler2D gNoise;
uniform vec4 islandPlace;
uniform vec3 gMean[ 11 ];
uniform vec4 grassEye;          // the camera, and the time
uniform vec2 grassAhead;
uniform vec4 grassCar;          // place, sine and cosine of the compass heading
uniform float grassLow;         // 1: out of the way of a system camera
uniform vec4 grassTrail[ TRAIL ];
uniform float grassWorn[ TRAIL ];
varying vec4 vBlade;            // colour, and how much light comes through
vec3 gPos = vec3( 0.0 );
vec3 gNormal = vec3( 0.0, 1.0, 0.0 );`

const VERTEX = /* glsl */ `
const vec2 WIND = vec2( 0.83, -0.56 );   // from the south-west (world/wb/scatter.py WIND)

float grassHash( vec2 p ) {
  vec3 q = fract( vec3( p.xyx ) * 0.1031 );
  q += dot( q, q.yzx + 33.33 );
  return fract( ( q.x + q.y ) * q.z );
}
float landPoint( ivec2 at ) { return heightPlace.z + float( texelFetch( heightMap, at, 0 ).r ) * heightPlace.w; }
// The land at p (island x, z) on its drawn triangles: height, and its slope along x and z.
vec3 landAt( vec2 p ) {
  vec2 f = vec2( p.x, - p.y ) - heightPlace.xy;
  ivec2 c = clamp( ivec2( floor( f ) ), ivec2( 0 ), textureSize( heightMap, 0 ) - 2 );
  f -= vec2( c );
  float a = landPoint( c ), d = landPoint( c + 1 );
  if ( f.x >= f.y ) {
    float b = landPoint( c + ivec2( 1, 0 ) );
    return vec3( a + f.x * ( b - a ) + f.y * ( d - b ), b - a, b - d );
  }
  float b = landPoint( c + ivec2( 0, 1 ) );
  return vec3( a + f.y * ( b - a ) + f.x * ( d - b ), d - b, a - b );
}
float fromLine( vec2 p, vec2 a, vec2 b ) {
  vec2 d = b - a, q = p - a;
  return length( q - d * clamp( dot( q, d ) / max( dot( d, d ), 1e-5 ), 0.0, 1.0 ) );
}

void grass() {
  vBlade = vec4( 0.0 );
  float side = grassSquare.x;
  vec2 centre = grassEye.xz + grassAhead * side * 0.3;
  vec2 p = ( grassPlace.xy + floor( centre / side - grassPlace.xy + 0.5 ) ) * side;
  float edge = 1.0 - smoothstep( 0.2, 0.5, length( p - centre ) / side );
  if ( edge <= 0.0 ) return;
  vec2 uv = ( p + islandPlace.xy ) * islandPlace.zw;
  vec4 here = textureLod( islandMap, uv, 0.0 );
  vec4 cover = textureLod( coverMap, uv, 0.0 );
#ifdef FLOWERS
  float grow = here.g * cover.g * 1.15;
#else
  float grow = here.g * 1.1;
#endif
  float size = smoothstep( 0.0, 0.22, grow * edge * 1.2 - grassPlace.z );
  if ( size <= 0.0 ) return;
  vec3 land = landAt( p );
  if ( land.x < 0.6 ) return;
  vec4 made = textureLod( groundMap, uv, 0.0 );
  vec4 slow = textureLod( gNoise, p / 61.0, 0.0 );
  vec4 mid = textureLod( gNoise, p / 11.0 + 0.17, 0.0 );
  float kind = position.z;
  float head = step( 9.5, kind );
  kind -= 10.0 * head;
  float any = grassHash( floor( p * 37.0 ) + kind * 7.13 );
  float other = fract( any * 57.31 );
  float turn = grassPlace.w * 6.2831853 + kind * 2.39996;
  vec2 outward = vec2( cos( turn ), sin( turn ) );
  // Bare patches on dry crests, as the ground has.
  size *= 1.0 - 0.85 * smoothstep( 0.26, 0.12, made.a + ( slow.g - 0.5 ) * 0.2 );

  vec2 root = p + outward * grassSquare.y * ( 0.25 + 0.75 * other );
  float ground = land.x + dot( land.yz, root - p );
  vec3 to = grassEye.xyz - vec3( root.x, ground, root.y );
  float away = length( to );
  size *= smoothstep( 0.5, 1.0, away );
  float t = position.y;
  float dune = smoothstep( 0.42, 0.3, made.b );

  // How tall, and which of the shapes: fine grass, bents with seed heads, broad blades in the damp, heather.
  float tall = cover.r * ( 0.62 + 0.75 * mid.g ) * ( 0.62 + 0.5 * any );
  float wide = 0.0045 + 0.007 * sqrt( tall );
  float lean = 0.28 + 0.4 * other;
  float taper = 1.0 - 0.28 * step( 0.4, t );
  float seed = 0.0, heath = 0.0;
#ifndef FLOWERS
  heath = step( fract( grassPlace.z * 7.7 + 0.3 * any ), cover.b * 0.92 );
  seed = ( 1.0 - heath ) * step( kind, 1.5 ) * step( 0.22, cover.r ) * step( grassPlace.w, 0.2 + 0.5 * smoothstep( 0.25, 0.6, cover.r ) );
  float broad = ( 1.0 - heath ) * ( 1.0 - seed ) * smoothstep( 0.6, 0.75, made.a + ( mid.b - 0.5 ) * 0.4 );
  tall *= 1.0 + 0.4 * seed + 0.2 * broad;
  wide *= 1.0 + 0.9 * broad;
  lean *= 1.0 - 0.35 * seed;
  if ( heath > 0.5 ) { tall = 0.13 + 0.15 * any; wide = 0.0085; lean = 0.6; taper = 1.0 + 0.6 * step( 0.4, t ); }
  if ( seed > 0.5 ) { if ( t > 0.4 && t < 0.9 ) t = 0.8; taper = t > 0.7 ? 0.9 : 0.45; }
#else
  tall = 0.09 + tall * ( 0.95 + 0.3 * any );
  wide = 0.004;
  lean *= 0.45;
#endif
  tall *= size;
  // Close to the camera no blade reaches up across the view.
  tall = min( tall, max( 0.08, to.y * 0.55 ) + 2.0 * smoothstep( 2.0, 6.0, away ) );

  // Under the wheels and the car.
  float pressed = 0.0;
  vec2 way = vec2( 0.0 );
  vec2 off = root - grassCar.xy;
  if ( dot( off, off ) < 900.0 ) {
    for ( int i = 0; i < TRAIL - 1; i ++ ) {
      vec4 a = grassTrail[ i ], b = grassTrail[ i + 1 ];
      float d = min( fromLine( root, a.xy, b.xy ), fromLine( root, a.zw, b.zw ) );
      float w = ( 1.0 - smoothstep( 0.2, 0.42, d ) ) * smoothstep( 0.0, 0.5, grassWorn[ i + 1 ] );
      if ( w > pressed ) { pressed = w; way = a.xy - b.xy; }
    }
    way /= max( length( way ), 1e-3 );
    // Compass heading to the island's axes: forward is (sin, -cos).
    vec2 forward = vec2( grassCar.z, - grassCar.w );
    vec2 q = abs( vec2( dot( off, vec2( - forward.y, forward.x ) ), dot( off, forward ) ) );
    float under = ( 1.0 - smoothstep( 0.78, 1.0, q.x ) ) * ( 1.0 - smoothstep( 1.95, 2.25, q.y ) );
    float low = grassLow * ( 1.0 - smoothstep( 3.2, 5.0, length( off ) ) );
    under = max( under, low );
    tall *= mix( 1.0, min( 1.0, mix( 0.13, 0.035, low ) / max( tall, 0.01 ) ), under );
    lean = mix( lean, 0.9, 0.6 * under );
  }

  // Gusts run over the land; blades shiver in them.
  float gust = textureLod( gNoise, p / 43.0 - WIND * grassEye.w * 0.075, 0.0 ).g;
  gust = gust * gust * ( 0.55 + 0.9 * textureLod( gNoise, p / 173.0 - WIND * grassEye.w * 0.02, 0.0 ).b );
  float shiver = sin( grassEye.w * ( 5.0 + 3.0 * any ) + turn * 3.0 ) * ( 0.02 + 0.06 * gust );
  float bendy = 1.0 - 0.75 * heath;
  vec2 bend = outward * lean * 0.75 + ( WIND * ( 0.1 + 0.75 * gust ) + outward.yx * shiver ) * bendy;
  bend = mix( bend, way * 1.25 + outward * 0.35, pressed );
  float over = length( bend );
  float stand = mix( 1.0 / sqrt( 1.0 + over * over ), 0.1, pressed );
  vec2 tip = bend * stand * mix( 1.0, 7.0, pressed );

  wide = max( wide, away * 0.0014 );
  vec2 look = normalize( to.xz + 1e-4 );
  vec2 across = vec2( - outward.y, outward.x );
  vec2 facing = vec2( - look.y, look.x );
  across = normalize( mix( across, facing * ( dot( across, facing ) < 0.0 ? - 1.0 : 1.0 ), 0.62 ) );

  vec3 base = vec3( root.x, ground - 0.012, root.y );
  gPos = base + tall * vec3( tip.x * t * t, t * ( 1.0 - 0.18 * over * t ) * stand, tip.y * t * t );
  vec3 slope = normalize( vec3( - land.y, 1.0, - land.z ) );
  gNormal = normalize( slope + 0.38 * vec3( outward.x, 0.0, outward.y ) * ( 0.3 + t ) );

  float rag = mid.r * 0.55 + 0.225 - 0.5;
  vec3 tone = grassColour( made.a, rag, cover ) * gMean[ 0 ];
  tone = mix( tone, vec3( 0.3, 0.285, 0.12 ), dune );
  tone *= ( 0.8 + 0.28 * slow.r + 0.12 * mid.g ) * mix( vec3( 1.0 ), vec3( 1.07, 1.0, 0.88 ), slow.b ) * here.a;
  // Dark between the stalks, light at the tips; far off the two come together.
  float close = 1.0 - smoothstep( 14.0, 40.0, away );
  tone *= mix( 1.0, mix( 0.45, 1.45, t ), 0.35 + 0.65 * close ) * ( 0.8 + 0.42 * any );
  tone = mix( tone, tone * vec3( 1.5, 1.22, 0.95 ), other * t * 0.7 );
  // Blades lying down show their whole length to the sky.
  tone *= 1.0 + pressed * ( 0.85 - 0.6 * t );
  float through = 0.75 * t;
#ifndef FLOWERS
  tone = mix( tone, mix( vec3( 0.4, 0.32, 0.15 ), vec3( 0.27, 0.19, 0.11 ), any ), seed * smoothstep( 0.6, 0.8, t ) );
  tone = mix( tone, mix( vec3( 0.045, 0.06, 0.025 ), mix( vec3( 0.2, 0.06, 0.15 ), vec3( 0.13, 0.07, 0.085 ), other ), smoothstep( 0.25, 0.7, t ) ), heath );
  gPos.xz += across * position.x * wide * taper;
#else
  if ( head > 0.5 ) {
    gPos = base + tall * vec3( tip.x, ( 1.0 - 0.18 * over ) * stand, tip.y );
    // Which flower: drifts of one kind, with a few of the others among them.
    float pick = mix( slow.a * 0.6 + mid.a * 0.4, any, step( 0.8, other ) );
    vec3 petal = pick < 0.36 ? vec3( 0.86, 0.85, 0.78 ) : pick < 0.64 ? vec3( 0.9, 0.62, 0.03 ) : pick < 0.82 ? vec3( 0.3, 0.16, 0.62 ) : vec3( 0.72, 0.05, 0.03 );
    float radius = ( pick < 0.36 ? 0.027 : pick < 0.64 ? 0.017 : pick < 0.82 ? 0.021 : 0.033 ) * ( 0.8 + 0.5 * other );
    radius = max( radius, away * 0.0014 ) * smoothstep( 0.0, 0.5, size );
    vec3 face = normalize( vec3( 0.0, 0.75, 0.0 ) + 0.6 * to / away + vec3( outward.x, 0.0, outward.y ) * 0.5 );
    vec3 u = normalize( cross( face, vec3( 0.31, 0.2, 0.93 ) ) );
    vec3 w = cross( face, u );
    float rim = length( position.xy );
    gPos += ( u * position.x + w * position.y + face * 0.25 * rim ) * radius;
    tone = rim > 0.5 ? petal * ( 0.85 + 0.3 * any ) : pick < 0.36 ? vec3( 0.8, 0.42, 0.02 ) : petal * 0.35;
    gNormal = normalize( face + slope );
    through = 0.5;
  } else {
    gPos.xz += across * position.x * max( wide, away * 0.0006 );
    tone *= 0.9;
  }
#endif
  vBlade = vec4( tone, through );
}`
