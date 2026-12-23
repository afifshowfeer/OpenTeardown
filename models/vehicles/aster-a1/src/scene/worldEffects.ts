import {
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
  Vector3,
  ZeroFactor,
  SrcColorFactor,
  type DirectionalLight,
  type HemisphereLight,
} from 'three'
import { CABIN_GLSL, cabinToCar } from './cabinCut.ts'
import { Effects, type ParticleSink, type TrackSink } from '../sim/effects.ts'
import type { TestDriveFrame } from '../sim/testDrive.ts'
import { groundHeight, resets, waterDepth } from '../sim/testDriveStore.ts'
import { carDirt } from './carProxy.ts'

/**
 * The car touching the world (WORLD_REVAMP.md phase 7): dust, thrown stones, mud clods, splashes, and tyre tracks, from
 * sim/effects.ts, which reads only the simulation's frame (so they are right in slow motion and in a replay).
 *
 * - **Particles:** one instanced draw from a pool (`EffectsSpec.particles`). Each particle is written once, when it is
 *   thrown: where, how fast, when, for how long. Its path is worked out in the vertex shader from the simulated time (`uNow`):
 *   dust slows in the air and drifts with the wind, stones and clods fly and fall, then lie a moment. Nothing moves on the
 *   processor. Dust is lit by the island's sun and sky as a soft ball, and fades where it meets the ground (not on Light).
 * - **Tracks:** a ring of ribbon pieces (`EffectsSpec.tracks`), one draw, multiplied over the ground (darker, so they are right
 *   in shadow and by night with no lighting of their own), lifted a little and pulled forward by polygon offset as the
 *   stones' shade is. Each piece knows when it was laid: a replay hides the ones laid after the moment it shows, and they
 *   fade out after `keep` seconds.
 * - **Dirt** builds up on the car (carProxy.ts `carDirt`), and a Reset cleans it.
 *
 * Both meshes ride on the island (World.tsx `rideOn`): their points are in the island's own axes (glTF: x, z, −y).
 */

export interface EffectsSpec {
  /** The share of particles thrown (sim/effects.ts), the pool, the track pieces, how long tracks last (s), soft edges. */
  share: number
  particles: number
  tracks: number
  keep: number
  soft: boolean
}

/** The effects drawn now, for the rig, which feeds them each frame (TestDriveRig.tsx). */
export const worldEffects: { now: WorldEffects | null } = { now: null }

/** The wind (world/wb/scatter.py WIND, from the south-west), island axes, m/s. */
const WIND = new Vector3(0.83, 0, -0.56).multiplyScalar(1.3)

/** How far tracks stand off the ground, m (polygon offset does the rest). */
const LIFT = 0.012

class Particles implements ParticleSink {
  readonly mesh: Mesh
  private readonly start: InstancedBufferAttribute
  private readonly vel: InstancedBufferAttribute
  private readonly look: InstancedBufferAttribute
  private readonly kind: InstancedBufferAttribute
  private next = 0
  /** Simulated time by which every particle has gone. */
  until = -Infinity

  constructor(readonly count: number, sun: Vector3, soft: boolean) {
    const g = new InstancedBufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0]), 3))
    g.setIndex([0, 1, 2, 2, 1, 3])
    const make = (n: number) => {
      const a = new InstancedBufferAttribute(new Float32Array(count * n), n)
      a.setUsage(DynamicDrawUsage)
      return a
    }
    this.start = make(4)
    this.vel = make(4)
    this.look = make(4)
    this.kind = make(2)
    // Never thrown: born long ago.
    for (let i = 0; i < count; i++) this.start.array[4 * i + 3] = -1e9
    g.setAttribute('aStart', this.start)
    g.setAttribute('aVel', this.vel)
    g.setAttribute('aLook', this.look)
    g.setAttribute('aKind', this.kind)
    g.instanceCount = count
    this.mesh = new Mesh(g, particleMaterial(sun, soft))
    this.mesh.name = 'WB_effects_particles'
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 5
    this.mesh.visible = false
  }

  get material() {
    return this.mesh.material as ShaderMaterial
  }

  add(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number,
    r: number, g: number, b: number, seed: number) {
    const i = this.next
    this.next = (i + 1) % this.count
    const now = this.material.uniforms.uNow.value as number
    // Island axes: (x, y, z) → (x, z, −y).
    put(this.start, i, x, z, -y, now)
    put(this.vel, i, vx, vz, -vy, life)
    put(this.look, i, r, g, b, size)
    const k = this.kind.array as Float32Array
    k[2 * i] = kind
    k[2 * i + 1] = seed
    this.kind.addUpdateRange(2 * i, 2)
    this.kind.needsUpdate = true
    this.until = Math.max(this.until, now + life)
  }

  clear() {
    const s = this.start.array as Float32Array
    for (let i = 0; i < this.count; i++) s[4 * i + 3] = -1e9
    this.start.clearUpdateRanges()
    this.start.needsUpdate = true
    this.until = -Infinity
  }

  /** Before a frame's particles are added: their ranges start afresh. */
  begin(now: number) {
    for (const a of [this.start, this.vel, this.look, this.kind]) a.clearUpdateRanges()
    this.material.uniforms.uNow.value = now
  }

  end(now: number) {
    this.mesh.visible = now < this.until
  }
}

function put(a: InstancedBufferAttribute, i: number, x: number, y: number, z: number, w: number) {
  const d = a.array as Float32Array
  d[4 * i] = x
  d[4 * i + 1] = y
  d[4 * i + 2] = z
  d[4 * i + 3] = w
  a.addUpdateRange(4 * i, 4)
  a.needsUpdate = true
}

function particleMaterial(sun: Vector3, soft: boolean) {
  return new ShaderMaterial({
    name: 'WB_effects_particles',
    defines: soft ? { SOFT: '' } : {},
    uniforms: {
      uNow: { value: 0 },
      uWind: { value: WIND },
      uSunDir: { value: sun.clone().normalize() },
      uSun: { value: new Vector3(3, 3, 3) },
      uSky: { value: new Vector3(1, 1, 1) },
      uGround: { value: new Vector3(0.4, 0.4, 0.4) },
      // Nothing thrown up shows inside the cabin (cabinCut.ts).
      cabinToCar,
    },
    vertexShader: /* glsl */ `
attribute vec4 aStart;
attribute vec4 aVel;
attribute vec4 aLook;
attribute vec2 aKind;
uniform float uNow;
uniform vec3 uWind;
uniform vec3 uSunDir;
uniform mat4 cabinToCar;
varying vec3 vCar;
varying vec4 vColour;
varying vec2 vUv;
varying vec2 vView;
varying vec3 vSun;
varying float vKind;
varying float vSeed;
varying float vAbove;
varying float vSize;
void main() {
  float age = uNow - aStart.w;
  float life = aVel.w;
  if ( age < 0.0 || age > life ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
  int kind = int( aKind.x + 0.5 );
  float k = age / life;
  float size = aLook.w;
  float alpha = 1.0;
  vec3 p;
  float turn = aKind.y * 6.2832;
  if ( kind == 0 || kind == 4 ) {
    // Dust and spray: thrown out, slowed by the air, carried by the wind; dust rises a little as it spreads, spray settles.
    float tau = kind == 0 ? 0.55 : 0.3;
    float drag = tau * ( 1.0 - exp( - age / tau ) );
    p = aStart.xyz + aVel.xyz * drag + uWind * ( age - drag ) * ( kind == 0 ? 1.0 : 0.3 ) + vec3( 0.0, kind == 0 ? 0.1 * age : - 0.5 * age * age, 0.0 );
    size *= 1.0 + ( kind == 0 ? 4.5 : 1.6 ) * sqrt( k );
    alpha = smoothstep( 0.0, 0.1, age ) * pow( 1.0 - k, 1.5 ) * ( kind == 0 ? 0.55 : 0.35 );
    turn += age * 0.25;
  } else {
    // Stones, clods and drops fly and fall; stones and clods then lie a moment.
    float flight = kind == 3 ? life : life - 1.4;
    float t = min( age, flight );
    p = aStart.xyz + aVel.xyz * t + vec3( 0.0, - 4.905 * t * t, 0.0 );
    alpha = kind == 3 ? 0.75 * ( 1.0 - k * k ) : 1.0 - smoothstep( life - 0.4, life, age );
    turn += t * 9.0;
  }
  vec2 corner = position.xy;
  vec2 c = mat2( cos( turn ), sin( turn ), - sin( turn ), cos( turn ) ) * corner;
  // The camera's right and up in the island's axes: the quad faces the camera.
  vec3 right = vec3( modelViewMatrix[ 0 ][ 0 ], modelViewMatrix[ 1 ][ 0 ], modelViewMatrix[ 2 ][ 0 ] );
  vec3 up = vec3( modelViewMatrix[ 0 ][ 1 ], modelViewMatrix[ 1 ][ 1 ], modelViewMatrix[ 2 ][ 1 ] );
  vec3 q = p + ( right * c.x + up * c.y ) * size;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( q, 1.0 );
  vCar = ( cabinToCar * modelMatrix * vec4( q, 1.0 ) ).xyz;
  vColour = vec4( aLook.rgb, alpha );
  vUv = corner * 2.0;
  vView = c * 2.0;
  vSun = normalize( ( modelViewMatrix * vec4( uSunDir, 0.0 ) ).xyz );
  vKind = aKind.x;
  vSeed = aKind.y;
  vAbove = q.y - ( aStart.y - 0.15 );
  vSize = size;
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uSun;
uniform vec3 uSky;
uniform vec3 uGround;
varying vec3 vCar;
varying vec4 vColour;
varying vec2 vUv;
varying vec2 vView;
varying vec3 vSun;
varying float vKind;
varying float vSeed;
varying float vAbove;
varying float vSize;
${CABIN_GLSL}
void main() {
  float d2 = dot( vView, vView );
  if ( d2 > 1.0 || inCabin( vCar ) ) discard;
  int kind = int( vKind + 0.5 );
  vec3 n = vec3( vView, sqrt( 1.0 - d2 ) );
  float alpha = vColour.a;
  float sunLight;
  if ( kind == 0 || kind == 4 ) {
    // A lumpy puff: three overlapping balls, turned with the particle.
    vec2 u = vUv;
    float s = vSeed * 40.0;
    float lumps = 0.55 + 0.45 * sin( u.x * 3.1 + s ) * sin( u.y * 2.7 + s * 1.3 ) + 0.25 * sin( ( u.x + u.y ) * 6.0 + s * 0.7 );
    alpha *= pow( 1.0 - d2, 1.4 ) * clamp( lumps, 0.25, 1.0 );
    // Light comes through a thin cloud: wrapped round, brighter towards the sun.
    sunLight = clamp( dot( n, vSun ) * 0.5 + 0.55, 0.0, 1.0 ) * ( 1.0 + 1.2 * pow( max( 0.0, - vSun.z ), 6.0 ) );
#ifdef SOFT
    alpha *= smoothstep( 0.0, 0.45 * vSize, vAbove );
#endif
  } else if ( kind == 3 ) {
    // A drop of muddy water: see-through, lit round, with a glint.
    alpha *= smoothstep( 1.0, 0.2, d2 ) * 0.6;
    sunLight = clamp( dot( n, vSun ) * 0.5 + 0.6, 0.0, 1.0 );
  } else {
    alpha *= smoothstep( 1.0, 0.6, d2 );
    sunLight = max( 0.0, dot( n, vSun ) );
  }
  if ( alpha < 0.004 ) discard;
  vec3 light = uSun * sunLight + mix( uGround, uSky, 0.5 + 0.5 * n.y );
  vec3 colour = vColour.rgb * light / 3.14159;
  if ( kind == 3 ) colour += uSun * 0.25 * pow( max( 0.0, dot( reflect( vec3( 0.0, 0.0, - 1.0 ), n ), vSun ) ), 24.0 );
  gl_FragColor = vec4( colour, alpha );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    transparent: true,
    depthWrite: false,
  })
}

class Tracks implements TrackSink {
  readonly mesh: Mesh
  private readonly position: BufferAttribute
  private readonly track: BufferAttribute
  private readonly time: BufferAttribute
  private next = 0
  /** Each wheel's last piece: its end (x, y), its end corners (left x y z, right x y z) and the distance along. */
  private readonly ends = new Float64Array(4 * 9)
  private readonly joined = new Uint8Array(4)

  constructor(readonly count: number, keep: number) {
    const g = new BufferGeometry()
    this.position = new BufferAttribute(new Float32Array(count * 12), 3)
    this.track = new BufferAttribute(new Float32Array(count * 16), 4)
    this.time = new BufferAttribute(new Float32Array(count * 4).fill(1e9), 1)
    for (const a of [this.position, this.track, this.time]) a.setUsage(DynamicDrawUsage)
    g.setAttribute('position', this.position)
    g.setAttribute('aTrack', this.track)
    g.setAttribute('aTime', this.time)
    const index = new Uint32Array(count * 6)
    for (let i = 0; i < count; i++) index.set([4 * i, 4 * i + 1, 4 * i + 2, 4 * i + 2, 4 * i + 1, 4 * i + 3], 6 * i)
    g.setIndex(new BufferAttribute(index, 1))
    this.mesh = new Mesh(g, trackMaterial(keep))
    this.mesh.name = 'WB_effects_tracks'
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 1
    this.mesh.visible = false
  }

  get material() {
    return this.mesh.material as ShaderMaterial
  }

  begin(now: number) {
    for (const a of [this.position, this.track, this.time]) a.clearUpdateRanges()
    this.material.uniforms.uNow.value = now
  }

  /** The car jumped: the next piece of each wheel starts on its own. */
  forget() {
    this.joined.fill(0)
  }

  lay(wheel: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, width: number, strength: number,
    kind: number, time: number) {
    const i = this.next
    this.next = (i + 1) % this.count
    const e = this.ends
    const o = 9 * wheel
    let dx = bx - ax, dy = by - ay
    const length = Math.hypot(dx, dy) || 1
    dx /= length
    dy /= length
    // Left of the way it goes: (−dy, dx).
    const hw = width / 2
    const lx = -dy * hw, ly = dx * hw
    const p = this.position.array as Float32Array
    let along = 0
    if (this.joined[wheel] && Math.abs(e[o] - ax) < 1e-6 && Math.abs(e[o + 1] - ay) < 1e-6) {
      // Carry on from the last piece's end, so the ribbon has no gaps at bends.
      setPoint(p, 4 * i, e[o + 2], e[o + 3], e[o + 4])
      setPoint(p, 4 * i + 1, e[o + 5], e[o + 6], e[o + 7])
      along = e[o + 8]
    } else {
      setPoint(p, 4 * i, ax + lx, ay + ly, at(ax + lx, ay + ly, az))
      setPoint(p, 4 * i + 1, ax - lx, ay - ly, at(ax - lx, ay - ly, az))
    }
    const lz = at(bx + lx, by + ly, bz), rz = at(bx - lx, by - ly, bz)
    setPoint(p, 4 * i + 2, bx + lx, by + ly, lz)
    setPoint(p, 4 * i + 3, bx - lx, by - ly, rz)
    e[o] = bx
    e[o + 1] = by
    e[o + 2] = bx + lx
    e[o + 3] = by + ly
    e[o + 4] = lz
    e[o + 5] = bx - lx
    e[o + 6] = by - ly
    e[o + 7] = rz
    e[o + 8] = along + length
    this.joined[wheel] = 1
    const t = this.track.array as Float32Array
    const end = along + length
    for (let c = 0; c < 4; c++) {
      const k = 16 * i + 4 * c
      t[k] = c % 2 ? 1 : -1
      t[k + 1] = c < 2 ? along : end
      t[k + 2] = strength
      t[k + 3] = kind
    }
    ;(this.time.array as Float32Array).fill(time, 4 * i, 4 * i + 4)
    this.position.addUpdateRange(12 * i, 12)
    this.track.addUpdateRange(16 * i, 16)
    this.time.addUpdateRange(4 * i, 4)
    this.position.needsUpdate = this.track.needsUpdate = this.time.needsUpdate = true
    this.mesh.visible = true
  }
}

/** The ground's height under a track's corner, lifted; where the ground is not known (or far off), the tyre's own height. */
function at(x: number, y: number, z: number) {
  const h = groundHeight(x, y)
  return (Number.isFinite(h) && Math.abs(h - z) < 0.3 ? h : z) + LIFT
}

/** Point k of the position array, from build axes to the island's. */
function setPoint(p: Float32Array, k: number, x: number, y: number, z: number) {
  p[3 * k] = x
  p[3 * k + 1] = z
  p[3 * k + 2] = -y
}

function trackMaterial(keep: number) {
  return new ShaderMaterial({
    name: 'WB_effects_tracks',
    uniforms: { uNow: { value: 0 }, uKeep: { value: keep } },
    vertexShader: /* glsl */ `
attribute vec4 aTrack;
attribute float aTime;
uniform float uNow;
varying vec4 vTrack;
varying float vAge;
void main() {
  vTrack = aTrack;
  vAge = uNow - aTime;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`,
    fragmentShader: /* glsl */ `
uniform float uKeep;
varying vec4 vTrack;
varying float vAge;
float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
void main() {
  // Laid after the moment a replay shows, or long gone.
  if ( vAge < - 0.002 || vAge > uKeep ) discard;
  float across = abs( vTrack.x );
  float along = vTrack.y;
  float strength = vTrack.z;
  int kind = int( vTrack.w + 0.5 );
  float fade = 1.0 - smoothstep( uKeep * 0.55, uKeep, vAge );
  float edge = 1.0 - smoothstep( 0.55, 1.0, across );
  float grain = hash( floor( vec2( along * 40.0, vTrack.x * 6.0 ) ) );
  vec3 tint;
  float dark;
  if ( kind == 0 ) {
    // Rubber: smeared, darker in the middle of the tyre, streaky along it.
    dark = strength * edge * ( 0.55 + 0.25 * grain ) * ( 0.85 + 0.15 * sin( along * 23.0 ) );
    tint = vec3( 0.18, 0.18, 0.19 );
  } else {
    // A pressed track: the tread's blocks, and its sides pushed up.
    float blocks = step( 0.45, fract( along * 7.5 + floor( vTrack.x * 1.5 + 1.5 ) * 0.5 ) );
    float sides = smoothstep( 0.55, 0.95, across );
    dark = strength * edge * ( 0.12 + 0.2 * blocks + 0.12 * grain );
    if ( kind == 3 ) { dark *= 1.4; tint = vec3( 0.42, 0.33, 0.25 ); }          // mud: deep and wet
    else if ( kind == 4 ) { dark *= 0.55 + 0.7 * sides; tint = vec3( 0.7, 0.62, 0.5 ); } // sand: soft ridges
    else if ( kind == 5 ) { dark *= 0.7; tint = vec3( 0.55, 0.62, 0.42 ); }      // grass: crushed
    else if ( kind == 1 ) { dark *= 0.85 + 0.3 * grain; tint = vec3( 0.6, 0.58, 0.55 ); } // gravel: stones pushed aside
    else tint = vec3( 0.55, 0.47, 0.38 );                                         // dirt
  }
  gl_FragColor = vec4( mix( vec3( 1.0 ), tint, clamp( dark * fade, 0.0, 0.9 ) ), 1.0 );
}`,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -3,
    blending: CustomBlending,
    blendSrc: ZeroFactor,
    blendDst: SrcColorFactor,
    toneMapped: false,
  })
}

export class WorldEffects {
  readonly group = new Group()
  readonly sim: Effects
  private readonly particles: Particles
  private readonly tracks: Tracks
  private lastResets = resets()
  private lastLive = -Infinity

  constructor(spec: EffectsSpec, sun: Vector3, private readonly sunLight: DirectionalLight, private readonly hemi: HemisphereLight) {
    this.group.name = 'WB_effects'
    this.sim = new Effects({ share: spec.share, water: waterDepth })
    this.particles = new Particles(spec.particles, sun, spec.soft)
    this.tracks = new Tracks(spec.tracks, spec.keep)
    this.group.add(this.tracks.mesh, this.particles.mesh)
    carDirt.value.set(0, 0)
    // For scripts (screenshots, checks): the effects now drawn.
    ;(globalThis as { __worldEffects?: WorldEffects }).__worldEffects = this
  }

  /**
   * From the frame now shown: `live` while driving (tracks are laid and the car gets dirty), not in a replay (which shows
   * the tracks laid until its moment, and throws what its frames throw).
   */
  update(f: TestDriveFrame, live: boolean) {
    const now = f.time
    if (resets() !== this.lastResets) {
      this.lastResets = resets()
      this.sim.clean()
      this.sim.forget()
      this.tracks.forget()
    }
    // A new drive starts its clock again: the old tracks would all be "from the future".
    if (live && now < this.lastLive - 1) this.tracks.forget()
    if (live) this.lastLive = now
    this.particles.begin(now)
    this.tracks.begin(now)
    this.sim.update(f, this.particles, live ? this.tracks : null, live)
    this.particles.end(now)
    carDirt.value.set(this.sim.out.dust, this.sim.out.mud)
    // The island's light as it is now (it dims by night).
    const u = this.particles.material.uniforms
    const s = this.sunLight
    ;(u.uSun.value as Vector3).set(s.color.r, s.color.g, s.color.b).multiplyScalar(s.intensity)
    const h = this.hemi
    ;(u.uSky.value as Vector3).set(h.color.r, h.color.g, h.color.b).multiplyScalar(h.intensity)
    ;(u.uGround.value as Vector3).set(h.groundColor.r, h.groundColor.g, h.groundColor.b).multiplyScalar(h.intensity)
  }

  dispose() {
    for (const m of [this.particles.mesh, this.tracks.mesh]) {
      m.geometry.dispose()
      ;(m.material as ShaderMaterial).dispose()
    }
    carDirt.value.set(0, 0)
  }
}
