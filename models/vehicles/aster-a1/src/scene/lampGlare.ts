import {
  AdditiveBlending, BufferAttribute, Color, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, ShaderMaterial, Vector3, Vector4,
  type Camera, type Object3D,
} from 'three'
import { CIRCUITS, type Circuit, type LampOutput, type Side } from '../sim/lights.ts'
import { AMBER, isDead, lampLook, type LampPoser } from './pose/lamps.ts'

/**
 * The glare of the lit lamps (docs/CAR_REVAMP.md 8.4): a soft bright spot over each, facing the camera, fading as its lamp
 * turns away and hidden behind whatever is in front of it. All of them in one draw call, and none when every lamp is
 * out. There is no bloom pass: this is all that makes a lamp look lit rather than painted.
 */

/** A layer of its own, so a camera that looks through the body leaves the glare out. */
export const GLARE_LAYER = 4

export function seeGlare(camera: Camera, on: boolean) {
  if (on) camera.layers.enable(GLARE_LAYER)
  else camera.layers.disable(GLARE_LAYER)
}

/** How far each circuit's glare reaches from a point of it, m, and how much light it adds on the screen. */
const GLARE: Record<Circuit, { radius: number; light: number }> = {
  LitBladeL: { radius: 0.13, light: 0.5 },
  LitBladeR: { radius: 0.13, light: 0.5 },
  LitTurnL: { radius: 0.19, light: 0.75 },
  LitTurnR: { radius: 0.19, light: 0.75 },
  LitDipped: { radius: 0.24, light: 0.75 },
  LitMain: { radius: 0.3, light: 0.9 },
  LitTail: { radius: 0.1, light: 0.32 },
  LitBrake: { radius: 0.2, light: 0.75 },
  LitBrakeHigh: { radius: 0.16, light: 0.6 },
  LitReverse: { radius: 0.15, light: 0.5 },
  LitFog: { radius: 0.22, light: 0.9 },
  LitPlate: { radius: 0.06, light: 0.2 },
  LitCabin: { radius: 0.1, light: 0.2 },
}

/** The glare's colours, added to the picture as it is on the screen (after the tone mapping). */
const WHITE = new Color(0.92, 0.96, 1), WARM = new Color(1, 0.88, 0.7), ORANGE = new Color(1, 0.5, 0.04), RED = new Color(1, 0.06, 0.03)
const glareColour = (c: Circuit, out: LampOutput) =>
  lampLook(c, out) === AMBER || c === 'LitTurnR' ? ORANGE : c === 'LitTail' || c === 'LitBrake' || c === 'LitBrakeHigh' || c === 'LitFog' ? RED
    : c === 'LitPlate' || c === 'LitCabin' ? WARM : WHITE

/** A lamp longer than this is several spots, m. */
const PIECE = 0.13
/** The glare stands this far out of its lamp towards the camera, m, so the bodywork round the lamp does not cut it. */
const LIFT = 0.16

export interface GlarePoint { circuit: Circuit; node: string; at: Vector3; facing: Vector3 }

/** Cuts a lamp's triangles into pieces at most `PIECE` long: each piece's middle, and the way it faces. */
export function glarePoints(lamps: LampPoser['lamps'], root: Object3D): GlarePoint[] {
  root.updateMatrixWorld(true)
  const toRoot = root.matrixWorld.clone().invert()
  const m = new Matrix4()
  const out: GlarePoint[] = []
  for (const { mesh, circuit, node } of lamps) {
    m.multiplyMatrices(toRoot, mesh.matrixWorld)
    const p = mesh.geometry.getAttribute('position')
    const index = mesh.geometry.index
    const corner = (k: number) => new Vector3().fromBufferAttribute(p, index ? index.getX(k) : k).applyMatrix4(m)
    const faces: { at: Vector3; way: Vector3 }[] = []
    for (let k = 0; k < (index ? index.count : p.count); k += 3) {
      const a = corner(k), b = corner(k + 1), c = corner(k + 2)
      faces.push({ at: a.clone().add(b).add(c).divideScalar(3), way: b.sub(a).cross(c.sub(a)) })
    }
    const split = (list: typeof faces) => {
      const size = new Vector3()
      const low = new Vector3(Infinity, Infinity, Infinity), high = low.clone().negate()
      for (const f of list) {
        low.min(f.at)
        high.max(f.at)
      }
      size.subVectors(high, low)
      const axis = size.x >= size.y && size.x >= size.z ? 'x' : size.z >= size.y ? 'z' : 'y'
      if (size[axis] > PIECE) {
        const n = Math.ceil(size[axis] / PIECE)
        const groups: (typeof faces)[] = Array.from({ length: n }, () => [])
        for (const f of list) groups[Math.min(n - 1, Math.floor(((f.at[axis] - low[axis]) / size[axis]) * n))].push(f)
        if (groups.filter((g) => g.length).length > 1) return groups.forEach((g) => g.length && split(g))
      }
      const at = new Vector3(), way = new Vector3()
      let area = 0
      for (const f of list) {
        const a = f.way.length()
        at.addScaledVector(f.at, a)
        area += a
        // A block of light is closed, so its faces' directions cancel out: only those looking away from the car count.
        if (f.way.dot(outwards(f.at)) > 0) way.add(f.way)
      }
      if (!(area > 0)) return
      at.divideScalar(area)
      out.push({ circuit, node, at, facing: way.lengthSq() > 0 ? way.normalize() : outwards(at).normalize() })
    }
    split(faces)
  }
  return out
}

/** Away from the car at a lamp: ahead or behind, and out to the side round the corners. */
const outwards = (p: Vector3) => new Vector3(Math.sign(p.x) * Math.max(0, Math.abs(p.x) - 0.6), 0, Math.sign(p.z))

const VERTEX = /* glsl */ `
attribute vec3 lampAt;
attribute vec3 lampFacing;
attribute float lampCircuit;
attribute float lampAlive;
uniform vec4 lampLight[ ${CIRCUITS.length} ];
uniform float glare;
varying vec2 vAt;
varying vec3 vLight;
void main() {
  vec4 light = lampLight[ int( lampCircuit + 0.5 ) ];
  vec4 middle = modelViewMatrix * vec4( lampAt, 1.0 );
  vec3 facing = normalize( ( modelViewMatrix * vec4( lampFacing, 0.0 ) ).xyz );
  float away = length( middle.xyz );
  vec3 towards = -middle.xyz / max( away, 1e-3 );
  float seen = smoothstep( 0.02, 0.65, dot( facing, towards ) );
  vAt = position.xy;
  seen *= lampAlive;
  vLight = light.rgb * seen;
  // Glare is made in the eye, so it hardly shrinks with distance.
  float radius = light.w * glare * ( 0.55 + 0.075 * away );
  vec4 at = projectionMatrix * vec4( middle.xy + position.xy * radius, middle.z, 1.0 );
  vec4 lifted = projectionMatrix * vec4( middle.xyz + towards * ${LIFT}, 1.0 );
  at.z = lifted.z / lifted.w * at.w;
  if ( seen <= 0.0 || light.r + light.g + light.b <= 0.0 ) at = vec4( 2.0, 2.0, 2.0, 1.0 );
  gl_Position = at;
}`

const FRAGMENT = /* glsl */ `
varying vec2 vAt;
varying vec3 vLight;
void main() {
  float r = length( vAt );
  if ( r >= 1.0 ) discard;
  float edge = 1.0 - r;
  gl_FragColor = vec4( vLight * ( 0.35 * edge * edge + 0.65 * pow( edge, 6.0 ) ), 1.0 );
}`

export class LampGlare {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>
  readonly points: GlarePoint[]
  private readonly light = CIRCUITS.map(() => new Vector4())
  private readonly root: Object3D
  private failed: Side | null = null

  /** Reads the model at rest and hangs the glare from `pose`, the group the model hangs from. */
  constructor(poser: LampPoser, root: Object3D, pose: Object3D) {
    this.root = root
    this.points = glarePoints(poser.lamps, root)
    const geometry = new InstancedBufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
    geometry.setIndex([0, 1, 2, 0, 2, 3])
    geometry.setAttribute('lampAt', new InstancedBufferAttribute(new Float32Array(this.points.flatMap((p) => p.at.toArray())), 3))
    geometry.setAttribute('lampFacing', new InstancedBufferAttribute(new Float32Array(this.points.flatMap((p) => p.facing.toArray())), 3))
    geometry.setAttribute('lampCircuit', new InstancedBufferAttribute(new Float32Array(this.points.map((p) => CIRCUITS.indexOf(p.circuit))), 1))
    geometry.setAttribute('lampAlive', new InstancedBufferAttribute(new Float32Array(this.points.length).fill(1), 1))
    geometry.instanceCount = this.points.length
    const material = new ShaderMaterial({
      name: 'Lamp_Glare', vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, blending: AdditiveBlending,
      toneMapped: false, uniforms: { lampLight: { value: this.light }, glare: { value: 1 } },
    })
    this.mesh = new Mesh(geometry, material)
    this.mesh.name = 'Lamp_Glare'
    this.mesh.frustumCulled = false
    this.mesh.matrixAutoUpdate = false
    this.mesh.renderOrder = 10
    this.mesh.raycast = () => {}
    this.mesh.layers.set(GLARE_LAYER)
    this.mesh.visible = false
    pose.add(this.mesh)
  }

  /** Follows the lamps; `size` widens the glare in the dark (1 by day); `failed` as in `LampPoser.pose`. */
  update(out: LampOutput, size = 1, failed: Side | null = null) {
    if (failed !== this.failed) {
      this.failed = failed
      const alive = this.mesh.geometry.getAttribute('lampAlive') as InstancedBufferAttribute
      this.points.forEach((p, i) => alive.setX(i, isDead(p, failed) ? 0 : 1))
      alive.needsUpdate = true
    }
    let any = false
    for (let i = 0; i < CIRCUITS.length; i++) {
      const c = CIRCUITS[i]
      const level = out[c]
      const look = glareColour(c, out)
      const k = level ? GLARE[c].light * (0.35 + 0.65 * level) : 0
      this.light[i].set(look.r * k, look.g * k, look.b * k, GLARE[c].radius)
      if (level) any = true
    }
    this.mesh.visible = any && this.root.visible
    this.mesh.material.uniforms.glare.value = size
    this.mesh.matrix.copy(this.root.matrix)
    this.mesh.matrixWorldNeedsUpdate = true
  }

  hide() {
    this.mesh.visible = false
  }

  dispose() {
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
