import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Matrix4, Mesh, Points, ShaderMaterial, Vector3, type Object3D } from 'three'
import { LAMP_KINDS, type LampKind, type LampLevels } from '../sim/lamps.ts'

/**
 * The glare round each lit lamp: a soft halo in the lamp's colour, brightest looking into it. One set of points drawn at once, found
 * from the model's lit parts (each `Lit_` mesh's patches of surface); hidden behind whatever stands nearer.
 */

/** Each kind's colour and the halo's radius, m, at full (0: none). */
const W = '#f2f7ff', R = '#ff1408', A = '#ff7a10'
const HALO: Record<LampKind, [string, number]> = {
  position: [W, 0.16], dipped: [W, 0.42], main: [W, 0.6], driving: [W, 0.65], roof: [W, 0.65], fog: [W, 0.36], turnL: [A, 0.3], turnR: [A, 0.3],
  sideL: [A, 0.1], sideR: [A, 0.1], marker: [W, 0.12], tail: [R, 0.14], brake: [R, 0.3], rearFog: [R, 0.3], reverse: [W, 0.3], plate: [W, 0], work: [W, 0.5],
  beacon: [A, 0.6], cab: [W, 0],
}
/** Lamps lit all round, whose halo shows from every side. */
const ROUND = new Set<LampKind>(['beacon'])
/** Patches nearer than this are one lamp, m. */
const SAME = 0.13

export class TruckGlare {
  readonly points: Points
  private readonly levels = new Float32Array(LAMP_KINDS.length)
  private readonly material: ShaderMaterial

  constructor(root: Object3D, private readonly pose: Object3D) {
    const at: number[] = [], way: number[] = [], tint: number[] = [], kind: number[] = [], size: number[] = []
    const inv = new Matrix4().copy(root.matrixWorld).invert(), m = new Matrix4(), v = new Vector3(), n = new Vector3(), c = new Color()
    LAMP_KINDS.forEach((k, index) => {
      const [colour, radius] = HALO[k]
      if (radius === 0) return
      const lamps: { p: Vector3; low: Vector3; high: Vector3; count: number }[] = []
      root.getObjectByName(`Lit_${k}`)?.traverse((o) => {
        if (!(o instanceof Mesh)) return
        m.multiplyMatrices(inv, o.matrixWorld)
        const p = o.geometry.attributes.position
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i).applyMatrix4(m)
          let l = lamps.find((x) => v.distanceTo(new Vector3().copy(x.p).divideScalar(x.count)) < SAME)
          if (!l) lamps.push((l = { p: new Vector3(), low: v.clone(), high: v.clone(), count: 0 }))
          l.p.add(v)
          l.low.min(v)
          l.high.max(v)
          l.count++
        }
      })
      c.set(colour)
      for (const l of lamps) {
        l.p.divideScalar(l.count)
        // Ahead, behind or to the side: the way its middle lies out from the truck's own.
        const z = l.p.z, side = k === 'sideL' || k === 'sideR'
        if (side) n.set(Math.sign(l.p.x), 0, 0)
        else n.set(0, 0, k === 'work' || z < 0 ? -1 : 1)
        // Just ahead of the lamp's front face and the lens on it (a round lamp's reflector lies deep behind its lens).
        if (n.x !== 0) l.p.x = n.x > 0 ? l.high.x + 0.05 : l.low.x - 0.05
        else if (!ROUND.has(k)) l.p.z = n.z > 0 ? l.high.z + 0.05 : l.low.z - 0.05
        at.push(l.p.x, l.p.y, l.p.z)
        way.push(n.x, n.y, ROUND.has(k) ? 0 : n.z)
        tint.push(c.r, c.g, c.b)
        kind.push(index)
        size.push(radius)
      }
    })
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3))
    g.setAttribute('way', new BufferAttribute(new Float32Array(way), 3))
    g.setAttribute('tint', new BufferAttribute(new Float32Array(tint), 3))
    g.setAttribute('kind', new BufferAttribute(new Float32Array(kind), 1))
    g.setAttribute('size', new BufferAttribute(new Float32Array(size), 1))
    this.material = new ShaderMaterial({
      uniforms: { levels: { value: this.levels }, scale: { value: 1 }, dark: { value: 0 } },
      vertexShader: `
        attribute vec3 way, tint; attribute float kind, size;
        uniform float levels[${LAMP_KINDS.length}], scale, dark;
        varying vec3 vTint;
        void main() {
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          float seen = dot(way, way) < 0.5 ? 1.0 : max(0.0, dot(normalize(-p.xyz), normalize((modelViewMatrix * vec4(way, 0.0)).xyz)));
          float level = levels[int(kind + 0.5)] * smoothstep(0.02, 0.9, seen);
          vTint = tint * level * mix(0.35, 0.9, dark);
          gl_Position = level > 0.004 ? projectionMatrix * p : vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = clamp(size * mix(0.7, 1.5, dark) * scale / max(0.5, -p.z), 0.0, 400.0);
        }`,
      fragmentShader: `
        varying vec3 vTint;
        void main() {
          float r = 2.0 * length(gl_PointCoord - 0.5);
          if (r > 1.0) discard;
          float k = (1.0 - r) * (1.0 - r);
          gl_FragColor = vec4(vTint * (k + 1.6 * exp(-r * r * 40.0)), 1.0);
        }`,
      transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false,
    })
    this.points = new Points(g, this.material)
    this.points.name = 'Truck_Glare'
    this.points.frustumCulled = false
    this.points.renderOrder = 10 // after the lamps' lenses, which would dim it
    this.points.raycast = () => {}
    pose.add(this.points)
  }

  /** `height`: the canvas's, pixels; `fov`: the camera's, degrees; `dark` 0 to 1. */
  update(levels: LampLevels, height: number, fov: number, dark: number, guards: boolean) {
    LAMP_KINDS.forEach((k, i) => { this.levels[i] = k === 'driving' && !guards ? 0 : levels[k] })
    this.material.uniforms.scale.value = height / Math.tan((fov * Math.PI) / 360)
    this.material.uniforms.dark.value = dark
    this.points.visible = this.levels.some((l) => l > 0)
  }

  dispose() {
    this.pose.remove(this.points)
    this.points.geometry.dispose()
    this.material.dispose()
  }
}
