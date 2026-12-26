import { Quaternion, Vector3, type BufferAttribute, type Mesh } from 'three'
import type { MovableSpec } from '@openteardown/drive/world/ground.ts'
import { PLACE } from '../sim/movables.ts'

/**
 * Draws what the car has knocked over (src/sim/movables.ts; world revamp 6.6). Cones and stands are part of the merged
 * meshes of objects.glb and stay there: one that moves has its own vertices rewritten where they are, so it costs no draw
 * call, keeps its colours, shadow and thin copy, and nothing at all happens until something is hit.
 */

/** One thing's vertices in one mesh: which, and where they and their normals are with it standing on its place (glTF axes, from its foot). */
interface Part { mesh: Mesh; at: number[]; points: Float32Array; normals: Float32Array }

/** A little round its outline, m: the vertices of a thing are those inside (nothing else stands that close). */
const MARGIN = 0.03

/** The vertices of `spec` among `count` points (x, y, z each, glTF axes of the island). */
export function verticesOf(spec: MovableSpec, get: (i: number, axis: 0 | 1 | 2) => number, count: number): number[] {
  // Out to the corners of a cone's square foot.
  let reach = 0
  for (let k = 0; k < spec.points.length; k += 3) reach = Math.max(reach, Math.hypot(spec.points[k], spec.points[k + 1]))
  reach += MARGIN
  const at: number[] = []
  for (let i = 0; i < count; i++) {
    const dx = get(i, 0) - spec.x, dy = -get(i, 2) - spec.y, up = get(i, 1) - spec.z
    if (dx * dx + dy * dy < reach * reach && up > -0.02 && up < spec.height + 0.05) at.push(i)
  }
  return at
}

export class WorldMovables {
  private readonly specs: MovableSpec[]
  private readonly parts: Part[][]
  private readonly drawn: Float64Array
  private readonly q = new Quaternion()
  private readonly v = new Vector3()

  /** `meshes`: the merged meshes the things may be in (and their thin copies). */
  constructor(specs: MovableSpec[], meshes: Mesh[]) {
    this.specs = specs
    this.drawn = new Float64Array(specs.length * PLACE)
    this.parts = specs.map((s, i) => {
      this.drawn.set([s.x, s.y, s.z, 1, 0, 0, 0], i * PLACE)
      const parts: Part[] = []
      for (const mesh of meshes) {
        const box = mesh.geometry.boundingBox ?? (mesh.geometry.computeBoundingBox(), mesh.geometry.boundingBox!)
        if (s.x < box.min.x - 1 || s.x > box.max.x + 1 || -s.y < box.min.z - 1 || -s.y > box.max.z + 1) continue
        const p = mesh.geometry.getAttribute('position') as BufferAttribute
        const n = mesh.geometry.getAttribute('normal') as BufferAttribute
        const at = verticesOf(s, (k, a) => p.getComponent(k, a), p.count)
        if (!at.length) continue
        const points = new Float32Array(at.length * 3), normals = new Float32Array(at.length * 3)
        at.forEach((k, j) => {
          points.set([p.getX(k) - s.x, p.getY(k) - s.z, p.getZ(k) + s.y], j * 3)
          normals.set([n.getX(k), n.getY(k), n.getZ(k)], j * 3)
        })
        parts.push({ mesh, at, points, normals })
      }
      return parts
    })
  }

  /** Vertices found for each thing, for the checks. */
  get found() {
    return this.parts.map((parts) => parts.reduce((n, p) => n + p.at.length, 0))
  }

  /** Puts the vertices of whatever has moved since the last call where `place` (movables.ts) says; true if anything had. */
  update(place: ArrayLike<number>) {
    const { drawn, q, v } = this
    let moved = false
    for (let i = 0; i < this.specs.length; i++) {
      const o = i * PLACE
      let same = true
      for (let k = 0; k < PLACE && same; k++) same = drawn[o + k] === place[o + k]
      if (same) continue
      moved = true
      for (let k = 0; k < PLACE; k++) drawn[o + k] = place[o + k]
      // Build axes to glTF: (x, y, z) to (x, z, -y), for the turn as for the place.
      q.set(place[o + 4], place[o + 6], -place[o + 5], place[o + 3])
      for (const part of this.parts[i]) {
        const g = part.mesh.geometry
        const p = g.getAttribute('position') as BufferAttribute, n = g.getAttribute('normal') as BufferAttribute
        let first = Infinity, last = 0
        for (let j = 0; j < part.at.length; j++) {
          const k = part.at[j]
          v.fromArray(part.points, j * 3).applyQuaternion(q)
          p.setXYZ(k, v.x + place[o], v.y + place[o + 2], v.z - place[o + 1])
          v.fromArray(part.normals, j * 3).applyQuaternion(q)
          n.setXYZ(k, v.x, v.y, v.z)
          first = Math.min(first, k)
          last = Math.max(last, k)
        }
        for (const a of [p, n]) {
          a.addUpdateRange(first * 3, (last - first + 1) * 3)
          a.needsUpdate = true
        }
        // It may be knocked out of the piece of land its mesh covers.
        const ball = g.boundingSphere ?? (g.computeBoundingSphere(), g.boundingSphere!)
        v.set(place[o], place[o + 2], -place[o + 1])
        ball.radius = Math.max(ball.radius, v.distanceTo(ball.center) + 1)
      }
    }
    return moved
  }
}
