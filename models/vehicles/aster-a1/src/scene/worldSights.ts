import {
  BatchedMesh, DataTexture, DoubleSide, FloatType, Group, Matrix4, Mesh, MeshStandardMaterial, Quaternion, RedFormat, Vector3,
  type BufferGeometry, type Euler, type IUniform, type Texture,
} from 'three'
import { LAYERS } from './worldGround.ts'
import { loadGlb, loadJson } from './worldData.ts'
import { replace } from './shaderPatch.ts'
import { underHills } from './worldHills.ts'
import { BOUNCE } from './worldSky.ts'
import { sightReactions } from '../sim/sightReactions.ts'

/**
 * The sights along the roads (world/wb/zones/sights.py says what they are; bake_sights.py writes them): everything that
 * stands, turns, floats or flies, in ONE BatchedMesh with one material and no texture of its own, so the lot costs one
 * draw call and one more in the shadow map. Rust, bare wood and the grain of rock come from the ground's own textures.
 *
 * Three versions of each: the far ones are loaded with the island, the middle and near ones after the first view (phones
 * stop at the middle ones), one mesh put into the batch a frame. Each thing takes the best version it has for its distance.
 * A change of version is a cross-fade by a screen-door dither, as the trees' (perf revamp phase 5): each thing has a twin
 * instance that shows the old version going out while the new one comes in, over `FADE_S`; a thing that appears or goes
 * fades by itself. Each instance's share of pixels is read by the shader from a small texture (`sFade`).
 */

export type Move =
  | { kind: 'spin'; at: number[]; axis: number[]; rate: number }
  | { kind: 'rock'; at: number[]; axis: number[]; by: number; period: number; rest?: number }
  | { kind: 'round'; at: number[]; r: [number, number]; period: number; phase: number; lean: number; lift: number; by: number }

interface Thing { g: string; sight: string; m: number[]; p: number[]; move?: Move }
export interface SightsFile {
  files: { near: string; mid: string; far: string }
  geometries: Record<string, { radius: number; triangles: number[]; vertices: number[] }>
  things: Thing[]
}

/** Near and middle versions are drawn to this many radii from the camera, and the far one to that many. */
const REACH = { full: { near: 11, mid: 36, far: 230 }, light: { near: 0, mid: 15, far: 150 } }
/** Never nearer than this, m: small things keep their best version while the car passes. */
const LEAST = { full: { near: 16, mid: 45, far: 140 }, light: { near: 0, mid: 16, far: 110 } }
/** Past a limit by this much before the next version comes, so that none flickers. */
const SLACK = 1.06
/** The versions are chosen again for one in so many things each frame. */
const SHARE = 6
/** How long a change of version takes to fade through, s. */
export const FADE_S = 0.45
/** Width of the fade texture, texels (one per instance). */
const FADE_ROW = 64

const turn = new Quaternion()
const tilt = new Quaternion()
const place = new Vector3()
const axis = new Vector3()
const ONE = new Vector3(1, 1, 1)
const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)

/** Where a moving part is at `t` seconds, in its sight's own axes (X right, Y up, Z to the front). */
export function moveAt(move: Move, t: number, out: Matrix4): Matrix4 {
  const wave = (period: number, phase = 0) => Math.sin((2 * Math.PI * t) / period + phase)
  switch (move.kind) {
    case 'spin':
      place.fromArray(move.at)
      turn.setFromAxisAngle(axis.fromArray(move.axis), (move.rate * t) % (2 * Math.PI))
      break
    case 'rock':
      place.fromArray(move.at)
      turn.setFromAxisAngle(axis.fromArray(move.axis), (move.rest ?? 0) + move.by * wave(move.period))
      break
    case 'round': {
      const a = move.phase + (2 * Math.PI * t) / move.period
      const way = Math.sign(move.period)
      place.fromArray(move.at)
      place.x += move.r[0] * Math.cos(a)
      place.z -= move.r[1] * Math.sin(a)
      place.y += move.lift * wave(Math.abs(move.period) * 0.37, move.phase * 3)
      const vx = -way * move.r[0] * Math.sin(a)
      const vz = -way * move.r[1] * Math.cos(a)
      turn.setFromAxisAngle(Y, Math.atan2(-vz, vx))
      turn.multiply(tilt.setFromAxisAngle(X, -way * move.lean + move.by * wave(3.7, move.phase)))
      break
    }
  }
  return out.compose(place, turn, ONE)
}

/** Which version (0 near, 1 middle, 2 far, 3 none) a thing of this radius takes at distance d, having had `was`. */
export function versionAt(radius: number, d: number, full: boolean, was = 3): number {
  const reach = full ? REACH.full : REACH.light
  const least = full ? LEAST.full : LEAST.light
  const limits = [Math.max(reach.near * radius, least.near), Math.max(reach.mid * radius, least.mid), Math.max(reach.far * radius, least.far)]
  for (let k = 0; k < 3; k++) if (d < limits[k] * (was <= k ? SLACK : 1)) return k
  return 3
}

interface Placed {
  id: number
  /** The instance that shows the old version while the new one fades in. */
  twin: number
  kind: number
  radius: number
  base: Matrix4
  move?: Move
  version: number
  x: number
  y: number
  z: number
  /** How far its fade has gone, 0 to 1 (1: none going on), and what it is: a change, coming or going. */
  fade: number
  fading: 'change' | 'in' | 'out' | null
  /** Moved by a reaction (a sheep stepped away, the rocking stone swinging) and not yet put back. */
  reacted?: boolean
}

/**
 * The dither weights of a thing's two instances `k` (0 to 1) through a fade: the coming one's share (positive: drawn where the
 * dither is below it), the going one's (negative: drawn where the dither is above one less than it). Pure, for the tests.
 */
export function fadeShares(kind: 'change' | 'in' | 'out', k: number): [main: number, twin: number] {
  if (kind === 'out') return [-(1 - k), 0]
  return [Math.max(k, 1e-3), kind === 'change' ? -(1 - k) : 0]
}

export class Sights {
  readonly group = new Group()
  private readonly batch: BatchedMesh
  private readonly fall: Mesh<BufferGeometry, MeshStandardMaterial>
  private readonly placed: Placed[] = []
  /** The batch's geometry for each kind and version, -1 until it is in. */
  private readonly made: number[][]
  private readonly kinds: string[]
  private waiting: { kind: number; version: number; geometry: BufferGeometry }[] = []
  private readonly file: SightsFile
  private readonly full: boolean
  private readonly time: IUniform<number>
  private frame = 0
  private asked = false
  private gone = false
  private readonly fades: DataTexture
  private readonly fadingNow = new Set<Placed>()
  private lastT = 0

  private constructor(file: SightsFile, far: Map<string, BufferGeometry>, full: boolean, material: MeshStandardMaterial, ground: Record<string, IUniform>, time: IUniform<number>) {
    this.file = file
    this.full = full
    this.time = time
    this.kinds = Object.keys(file.geometries)
    this.made = this.kinds.map(() => [-1, -1, -1])
    let vertices = 0
    let indices = 0
    for (const g of Object.values(file.geometries)) {
      for (const k of full ? [0, 1, 2] : [1, 2]) {
        vertices += g.vertices[k]
        indices += 3 * g.triangles[k]
      }
    }
    // Two instances a thing: itself and its twin for fades.
    const instances = file.things.length * 2
    this.fades = new DataTexture(new Float32Array(FADE_ROW * Math.ceil(instances / FADE_ROW)).fill(1), FADE_ROW, Math.ceil(instances / FADE_ROW), RedFormat, FloatType)
    this.fades.needsUpdate = true
    ;(material.userData as { fades: IUniform }).fades.value = this.fades
    this.batch = new BatchedMesh(instances, vertices, indices, material)
    this.batch.name = 'Sights'
    this.batch.castShadow = this.batch.receiveShadow = true
    this.batch.frustumCulled = false
    this.batch.perObjectFrustumCulled = true
    this.batch.sortObjects = false
    this.group.name = 'Sights'
    this.group.add(this.batch)
    this.fall = new Mesh(far.get('waterfall'), fallMaterial(ground, time))
    this.fall.name = 'Waterfall'
    this.fall.receiveShadow = false
    this.group.add(this.fall)
    this.kinds.forEach((name, k) => this.put(k, 2, far.get(name)!))
    for (const t of file.things) {
      const kind = this.kinds.indexOf(t.g)
      const base = new Matrix4().set(
        t.m[0], t.m[3], t.m[6], t.p[0], t.m[1], t.m[4], t.m[7], t.p[1], t.m[2], t.m[5], t.m[8], t.p[2], 0, 0, 0, 1)
      const id = this.batch.addInstance(this.made[kind][2])
      const twin = this.batch.addInstance(this.made[kind][2])
      this.batch.setVisibleAt(twin, false)
      const move = t.move
      // A thing that goes far from its place is measured from the middle of its way.
      const mid = move && 'at' in move ? new Vector3().fromArray(move.at).applyMatrix4(base) : new Vector3().setFromMatrixPosition(base)
      this.placed.push({ id, twin, kind, radius: file.geometries[t.g].radius * base.getMaxScaleOnAxis(), base, move, version: 2, x: mid.x, y: mid.y, z: mid.z, fade: 1, fading: null })
      const at = move ? moveAt(move, 0, new Matrix4()).premultiply(base) : base
      this.batch.setMatrixAt(id, at)
      this.batch.setMatrixAt(twin, at)
    }
  }

  static async load(file: string, ground: Record<string, IUniform>, sky: Texture, skyTurn: Euler, full: boolean): Promise<Sights> {
    const spec = await loadJson<SightsFile>(file)
    const far = await versions(spec.files.far)
    const time = { value: 0 }
    return new Sights(spec, far, full, sightsMaterial(ground, sky, skyTurn, time, full), ground, time)
  }

  private put(kind: number, version: number, geometry: BufferGeometry) {
    this.made[kind][version] = this.batch.addGeometry(geometry)
    geometry.dispose()
  }

  /** After the first view: the better versions, the middle ones first. */
  private async more() {
    for (const version of this.full ? [1, 0] : [1]) {
      const got = await versions(version ? this.file.files.mid : this.file.files.near)
      if (this.gone) return
      this.kinds.forEach((name, kind) => this.waiting.push({ kind, version, geometry: got.get(name)! }))
    }
  }

  /** (x, y, z): the camera in the island's axes (glTF); t: seconds. */
  update(x: number, y: number, z: number, t: number) {
    this.time.value = t
    const dt = Math.min(0.1, Math.max(0, t - this.lastT))
    this.lastT = t
    if (!this.asked) {
      this.asked = true
      this.more().catch((e) => console.warn('The sights stay as they are from afar:', e))
    }
    const next = this.waiting.shift()
    if (next) this.put(next.kind, next.version, next.geometry)
    const turnNow = this.frame++ % SHARE
    const react = sightReactions
    for (let i = 0; i < this.placed.length; i++) {
      const p = this.placed[i]
      if (i % SHARE === turnNow) {
        let v = versionAt(p.radius, Math.hypot(p.x - x, p.y - y, p.z - z), this.full, p.version)
        // The best it has so far.
        while (v < 2 && this.made[p.kind][v] < 0) v++
        if (v !== p.version) this.change(p, v)
      }
      if (p.move && (p.version < 3 || p.fading === 'out')) {
        moveAt(p.move, t, matrix).premultiply(p.base)
        this.batch.setMatrixAt(p.id, matrix)
        if (p.fading === 'change') this.batch.setMatrixAt(p.twin, matrix)
      } else if (react && (p.version < 3 || p.fading === 'out')) {
        // A sheep stepped away, the rocking stone swinging (sightReactions.ts; the island's x, y are glTF's x, -z).
        const sheep = react.sheepAt(i), rock = sheep ? null : react.rockAt(i)
        const was = p.reacted
        if (sheep && (sheep.dx || sheep.dy)) {
          matrix.makeTranslation(sheep.dx, sheep.dz, -sheep.dy).multiply(p.base)
          p.reacted = true
        } else if (rock && rock.angle) {
          turn.setFromAxisAngle(axis.set(rock.ax, 0, -rock.ay), rock.angle)
          matrix.makeRotationFromQuaternion(turn)
          pivot.makeTranslation(p.x, p.y, p.z)
          matrix.premultiply(pivot).multiply(unpivot.makeTranslation(-p.x, -p.y, -p.z)).multiply(p.base)
          p.reacted = true
        } else {
          matrix.copy(p.base)
          p.reacted = false
        }
        if (p.reacted || was) {
          this.batch.setMatrixAt(p.id, matrix)
          if (p.fading === 'change') this.batch.setMatrixAt(p.twin, matrix)
        }
      }
    }
    this.stepFades(dt)
  }

  /** Starts a thing's fade from its version to `v`. */
  private change(p: Placed, v: number) {
    const was = p.version
    // A fade still going on ends where it is.
    if (p.fading === 'change') this.batch.setVisibleAt(p.twin, false)
    if (v < 3 && was < 3) {
      this.batch.setGeometryIdAt(p.twin, this.made[p.kind][was])
      this.batch.setVisibleAt(p.twin, true)
      this.batch.setGeometryIdAt(p.id, this.made[p.kind][v])
      p.fading = 'change'
    } else if (v < 3) {
      this.batch.setGeometryIdAt(p.id, this.made[p.kind][v])
      this.batch.setVisibleAt(p.id, true)
      p.fading = 'in'
    } else {
      p.fading = 'out'
    }
    p.fade = 0
    p.version = v
    this.fadingNow.add(p)
    this.setShares(p)
  }

  private setShares(p: Placed) {
    const [main, twin] = p.fading ? fadeShares(p.fading, p.fade) : [1, 1]
    const data = this.fades.image.data as Float32Array
    data[p.id] = main
    data[p.twin] = twin
    this.fades.needsUpdate = true
  }

  private stepFades(dt: number) {
    for (const p of this.fadingNow) {
      p.fade = Math.min(1, p.fade + dt / FADE_S)
      if (p.fade >= 1) {
        if (p.fading === 'change') this.batch.setVisibleAt(p.twin, false)
        if (p.fading === 'out') this.batch.setVisibleAt(p.id, false)
        p.fading = null
        this.fadingNow.delete(p)
      }
      this.setShares(p)
    }
  }

  dispose() {
    this.gone = true
    for (const w of this.waiting) w.geometry.dispose()
    this.batch.dispose()
    this.fades.dispose()
    this.fall.geometry.dispose()
    this.fall.material.dispose()
    ;(this.batch.material as MeshStandardMaterial).dispose()
  }
}

const matrix = new Matrix4()
const pivot = new Matrix4()
const unpivot = new Matrix4()

/** The geometries of one file, by name, their colours and surfaces under names three.js does nothing with. */
async function versions(file: string) {
  const out = new Map<string, BufferGeometry>()
  const gltf = await loadGlb(file)
  gltf.scene.traverse((o) => {
    const mesh = o as Mesh
    if (!mesh.isMesh) return
    const g = mesh.geometry
    if (g.hasAttribute('color')) g.setAttribute('tint', g.getAttribute('color'))
    g.setAttribute('surf', g.getAttribute('_surf'))
    g.deleteAttribute('color')
    g.deleteAttribute('_surf')
    out.set(mesh.name, g)
  })
  return out
}

function sightsMaterial(ground: Record<string, IUniform>, sky: Texture, skyTurn: Euler, time: IUniform<number>, full: boolean) {
  const material = new MeshStandardMaterial({ roughness: 1, metalness: 0, envMap: sky, envMapIntensity: BOUNCE })
  material.name = 'WB_sights_game'
  material.envMapRotation = skyTurn
  const fades: IUniform<Texture | null> = { value: null }
  ;(material.userData as { fades: IUniform }).fades = fades
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { gColour: ground.gColour, gNormal: ground.gNormal, gNoise: ground.gNoise, gMean: ground.gMean, sightsTime: time, sFade: fades })
    let v = replace(shader.vertexShader, '#include <common>', `#include <common>
uniform highp sampler2D sFade;
flat out float vSFade;
attribute vec4 tint;
attribute vec4 surf;
uniform float sightsTime;
varying vec4 vTint;
varying vec4 vSurf;
varying vec3 vOwn;
varying vec3 vOwnShape;`)
    v = replace(v, '#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_BATCHING
{
  int i = int( getIndirectIndex( gl_DrawID ) );
  vSFade = texelFetch( sFade, ivec2( i % ${FADE_ROW}, i / ${FADE_ROW} ), 0 ).r;
}
#else
vSFade = 1.0;
#endif
vTint = tint;
vSurf = surf;
vOwn = position;
vOwnShape = normal;
#ifdef USE_BATCHING
{
  vec3 at = batchingMatrix[ 3 ].xyz;
  // Cloth in the wind: gusts that run down it. Wings: some beats, then a glide.
  float cloth = max( surf.w - 0.502, 0.0 ) * 2.0;
  float gust = 0.6 + 0.4 * sin( sightsTime * 0.7 + at.x * 0.05 );
  float wave = sightsTime * 4.1 + dot( position, vec3( 1.9, 1.3, 1.6 ) ) + at.x;
  transformed += cloth * gust * vec3( sin( wave ), 0.35 * sin( wave * 1.7 ), cos( wave * 0.83 ) );
  float wing = max( 0.498 - surf.w, 0.0 ) * 2.0;
  float beat = smoothstep( -0.1, 0.5, sin( sightsTime * 0.31 + at.y * 0.7 ) );
  transformed.y += wing * wing * ( beat * 0.95 * sin( sightsTime * 8.5 + at.y * 3.0 ) + 0.12 );
}
#endif`)
    shader.vertexShader = v
    let f = replace(shader.fragmentShader, '#include <common>', `#include <common>
#define ROCK ${LAYERS.indexOf('rock')}
precision highp sampler2DArray;
uniform sampler2DArray gColour;
uniform sampler2DArray gNormal;
uniform sampler2D gNoise;
uniform vec3 gMean[ ${LAYERS.length} ];
uniform mat3 normalMatrix;
varying vec4 vTint;
varying vec4 vSurf;
varying vec3 vOwn;
varying vec3 vOwnShape;
flat in float vSFade;
float sRough;
float sMetal;
float sBayer( vec2 p ) {
  ivec2 i = ivec2( mod( p, 4.0 ) );
  int a = i.x & 1, b = i.y & 1, c = ( i.x >> 1 ) & 1, d = ( i.y >> 1 ) & 1;
  return ( float( a * 8 + b * 12 - 16 * a * b + c * 2 + d * 3 - 4 * c * d ) + 0.5 ) / 16.0;
}`)
    // A version fading in or out (Sights.change): its share of the pixels, the other version's the rest.
    f = replace(f, '#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
if ( vSFade < 1.0 ) {
  float b = sBayer( gl_FragCoord.xy );
  if ( vSFade > 0.0 ? b >= vSFade : b < 1.0 + vSFade ) discard;
}`)
    f = replace(f, '#include <map_fragment>', `{
  vec3 colour = vTint.rgb * vTint.rgb;
  sRough = vSurf.x;
  sMetal = vSurf.y;
  // Read from the side it faces most, in the thing's own axes.
  vec3 side = abs( vOwnShape );
  vec2 uv = side.y > max( side.x, side.z ) ? vOwn.xz : side.x > side.z ? vOwn.zy : vOwn.xy;
  vec2 dx = dFdx( uv ), dy = dFdy( uv );
  float rock = max( vSurf.z - 0.5, 0.0 ) * 2.0;
  if ( rock > 0.05 ) {
    vec3 grain = textureGrad( gColour, vec3( uv * 0.23, float( ROCK ) ), dx * 0.23, dy * 0.23 ).rgb / gMean[ ROCK ];
    colour *= mix( vec3( 1.0 ), grain, rock * 0.85 );
    float big = textureGrad( gNoise, uv * 0.021, dx * 0.021, dy * 0.021 ).g;
    colour *= 0.78 + 0.44 * big;
  } else if ( vSurf.z > 0.02 ) {
    // Paint goes in patches and in runs below them: rust under it, or bare wood.
    float patches = textureGrad( gNoise, uv * 0.11, dx * 0.11, dy * 0.11 ).r;
    float runs = textureGrad( gNoise, uv * vec2( 0.9, 0.07 ), dx * vec2( 0.9, 0.07 ), dy * vec2( 0.9, 0.07 ) ).g;
    float fine = textureGrad( gNoise, uv * 0.83, dx * 0.83, dy * 0.83 ).b;
    float worn = vSurf.z * 2.08;
    float gone = smoothstep( 1.0 - 0.62 * worn, 1.12 - 0.55 * worn, patches * 0.5 + runs * 0.28 + fine * 0.26 );
    vec3 under = mix( vec3( 0.10, 0.036, 0.014 ), vec3( 0.20, 0.085, 0.03 ), fine );
    colour = mix( colour * ( 0.86 + 0.28 * runs ), under, gone * 0.85 );
    sRough = mix( sRough, 0.92, gone );
    sMetal *= 1.0 - gone;
  }
  // Dirt gathers where the sky does not reach.
  diffuseColor.rgb = colour * mix( 0.7, 1.0, vTint.a );
}`)
    f = replace(f, '#include <roughnessmap_fragment>', 'float roughnessFactor = sRough;')
    f = replace(f, '#include <metalnessmap_fragment>', 'float metalnessFactor = sMetal;')
    if (full) {
      f = replace(f, '#include <normal_fragment_maps>', `if ( vSurf.z > 0.55 ) {
  vec3 side = abs( vOwnShape );
  bool top = side.y > max( side.x, side.z ), east = side.x > side.z;
  vec2 uv = ( top ? vOwn.xz : east ? vOwn.zy : vOwn.xy ) * 0.23;
  vec2 t = ( texture( gNormal, vec3( uv, float( ROCK ) ) ).xy * 2.0 - 1.0 ) * ( vSurf.z - 0.5 ) * 2.4;
  // Tilted in view space along the way the picture runs there.
  vec3 px = dFdx( vViewPosition ), py = dFdy( vViewPosition );
  vec2 ux = dFdx( uv ), uy = dFdy( uv );
  vec3 along = px * uy.y - py * ux.y, up = py * ux.x - px * uy.x;
  float way = sign( ux.x * uy.y - ux.y * uy.x );
  float size = max( length( along ), length( up ) );
  if ( size > 1e-9 ) normal = normalize( normal + ( along * t.x - up * t.y ) * way / size );
}`)
    }
    f = replace(f, '#include <aomap_fragment>', `reflectedLight.indirectDiffuse *= 0.25 + 0.75 * vTint.a;
reflectedLight.indirectSpecular *= vTint.a * vTint.a;`)
    // What mirrors shows the sky as it is; the rest takes it at the land's share (BOUNCE).
    shader.fragmentShader = f
    underHills(shader, ground)
  }
  material.customProgramCacheKey = () => `world-sights-${full}`
  return material
}

/**
 * The waterfall (world/wb/zones/sights.py falling_water), one sheet: what falls, the pool under it and the spray. Streaks of the
 * noise tile run down it, the near ones faster; white where it falls, dark where it lies.
 */
function fallMaterial(ground: Record<string, IUniform>, time: IUniform<number>) {
  const material = new MeshStandardMaterial({ roughness: 0.5, metalness: 0, transparent: true, depthWrite: false, side: DoubleSide })
  material.name = 'WB_waterfall'
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { gNoise: ground.gNoise, sightsTime: time })
    shader.vertexShader = replace(replace(shader.vertexShader, '#include <common>', `#include <common>
attribute vec4 surf;
varying vec2 vFlow;
varying vec2 vWhat;`), '#include <begin_vertex>', `#include <begin_vertex>
vFlow = uv;
vWhat = surf.xy;`)
    const f = replace(shader.fragmentShader, '#include <common>', `#include <common>
uniform sampler2D gNoise;
uniform float sightsTime;
varying vec2 vFlow;
varying vec2 vWhat;`)
    shader.fragmentShader = replace(f, '#include <map_fragment>', `{
  vec3 colour;
  float cover;
  if ( vWhat.x < 0.25 ) {
    float drop = sightsTime * 0.16;
    float thick = texture2D( gNoise, vec2( vFlow.x * 0.11, vFlow.y * 0.012 - drop * 0.9 ) ).r;
    float threads = texture2D( gNoise, vec2( vFlow.x * 0.37 + 0.3, vFlow.y * 0.021 - drop * 1.5 ) ).g;
    float beads = texture2D( gNoise, vec2( vFlow.x * 0.8, vFlow.y * 0.09 - drop * 3.2 ) ).b;
    float body = thick * 0.5 + threads * 0.4 + beads * 0.22;
    cover = smoothstep( 0.30, 0.62, body + ( vWhat.y - 0.75 ) * 0.9 ) * smoothstep( 0.0, 0.25, vWhat.y );
    colour = mix( vec3( 0.34, 0.44, 0.46 ), vec3( 0.95, 0.97, 0.98 ), smoothstep( 0.4, 0.75, body ) );
  } else if ( vWhat.x < 0.75 ) {
    float ring = texture2D( gNoise, vFlow * 0.13 + vec2( sightsTime * 0.03, sightsTime * 0.05 ) ).r;
    float foam = smoothstep( 0.55, 0.9, ring + 0.5 - length( vFlow - vec2( 0.0, 3.0 ) ) * 0.09 );
    colour = mix( vec3( 0.02, 0.06, 0.06 ), vec3( 0.8 ), foam );
    cover = ( 0.75 + 0.25 * foam ) * smoothstep( 0.0, 0.2, vWhat.y );
  } else {
    float cloud = texture2D( gNoise, vFlow * vec2( 0.045, 0.05 ) - vec2( sightsTime * 0.012, sightsTime * 0.045 ) ).a;
    colour = vec3( 0.93, 0.96, 0.98 );
    cover = vWhat.y * smoothstep( 0.25, 0.95, cloud ) * 0.5;
  }
  diffuseColor = vec4( colour, cover );
}`)
  }
  material.customProgramCacheKey = () => 'world-waterfall'
  return material
}
