/**
 * The truck's shadow on the island (src/scene/truckShadow.ts), on the model itself: what casts lies on the parts as drawn, however
 * the truck stands; see-through casings, guards taken off and an empty bed cast nothing; and it stays one small draw.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BufferGeometry, Matrix4, Mesh, Object3D, Vector3 } from 'three'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { SHADOW_LAYER } from '../../aster-a1/src/scene/worldScatter.ts'
import { TruckPoser } from '../src/scene/truckPose.ts'
import { castersOf, TruckShadow } from '../src/scene/truckShadow.ts'
import { WHEELS } from '../src/sim/contracts.ts'
import { LOCK_TURNS, wheelAngles } from '../src/sim/steering.ts'
import { Truck } from '../src/sim/truck.ts'
import { readGlb, sceneOf, trianglesOf } from './helpers/modelFile.ts'

const file = readGlb('model.glb')
/** The meshes' shapes, one for all the nodes that share a mesh, as the browser's loader has them. */
const shapes = new Map<number, BufferGeometry>()

/** The model with its meshes' shapes, its poser and its shadow; and a truck that stands as it is put. */
function truck() {
  const root = sceneOf(file.gltf), pose = new Object3D()
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return
    const index = file.gltf.nodes.find((n) => n.name === o.name)!.mesh!
    if (!shapes.has(index)) shapes.set(index, new BufferGeometry().setFromPoints(trianglesOf(file, o.name)))
    o.geometry = shapes.get(index)!
  })
  pose.add(root)
  const poser = new TruckPoser(root), shadow = new TruckShadow(root, pose), real = new Truck()
  real.reset(flatGround(0), 0, 2, 0, { gear: 0, running: true, parked: true })
  const stand = { guards: true, handwheel: 0, steerAngle: new Float64Array(8), spin: new Float64Array(WHEELS), axles: { heave: new Float64Array(4), roll: new Float64Array(4) } }
  const chassis = Object.create(real.chassis, Object.fromEntries(Object.keys(stand).map((k) => [k, { get: () => stand[k as keyof typeof stand] }])))
  const t = Object.create(real, { chassis: { value: chassis } }) as Truck
  return {
    root, pose, stand, shadow,
    /** Poses the truck and gives every point of the shadow's copies that cast, in the scene. */
    cast(ballast: number, seeThrough = false) {
      poser.pose(t, 0, ballast)
      shadow.update(seeThrough)
      pose.updateMatrixWorld(true)
      const { mesh } = shadow, out: Vector3[] = [], m = new Matrix4()
      for (let i = 0; i < mesh.instanceCount; i++) {
        if (!mesh.getVisibleAt(i)) continue
        mesh.getMatrixAt(i, m).premultiply(mesh.matrixWorld)
        const range = mesh.getGeometryRangeAt(mesh.getGeometryIdAt(i))!
        for (let k = 0; k < range.vertexCount; k++) out.push(new Vector3().fromBufferAttribute(mesh.geometry.attributes.position, range.vertexStart + k).applyMatrix4(m))
      }
      return out
    },
  }
}

/** Whether one of the points lies within `NEAR` of another: half the way across a cell of the copies' coarsest grid, and a little. */
const NEAR = 0.065
function near(points: Vector3[]) {
  const cell = NEAR, cells = new Map<string, Vector3[]>()
  const key = (x: number, y: number, z: number) => `${x} ${y} ${z}`
  const of = (n: number) => Math.floor(n / cell)
  for (const p of points) {
    const k = key(of(p.x), of(p.y), of(p.z))
    const list = cells.get(k)
    if (list) list.push(p)
    else cells.set(k, [p])
  }
  return (p: Vector3) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let l = -1; l <= 1; l++) {
      if (cells.get(key(of(p.x) + i, of(p.y) + j, of(p.z) + l))?.some((q) => q.distanceTo(p) <= NEAR)) return true
    }
    return false
  }
}

/** The points of the meshes that cast, in the scene, as drawn (one for each millimetre); or of those that stay solid alone. */
function drawn(root: Object3D, solidOnly = false) {
  const out: Vector3[] = []
  for (const { mesh, casing } of castersOf(root)) {
    if (casing && solidOnly) continue
    const p = mesh.geometry.attributes.position, seen = new Set<number>()
    for (let k = 0; k < p.count; k++) {
      const [x, y, z] = [p.getX(k), p.getY(k), p.getZ(k)].map((n) => Math.round(n * 1000) + 32768)
      const at = (x * 65536 + y) * 65536 + z
      if (seen.has(at)) continue
      seen.add(at)
      out.push(new Vector3().fromBufferAttribute(p, k).applyMatrix4(mesh.matrixWorld))
    }
  }
  return out
}

test('what casts lies on the truck as drawn: standing still, and at full lock with its axles up, down and leaning and its wheels turned', () => {
  const { root, pose, stand, cast } = truck()
  for (const moved of [false, true]) {
    if (moved) {
      pose.position.set(4, 1, -2)
      pose.rotation.set(0.1, 0.4, -0.08)
      stand.handwheel = LOCK_TURNS
      wheelAngles(1, stand.steerAngle)
      stand.axles.heave.set([0.07, -0.1, 0.05, -0.05])
      stand.axles.roll.set([0.1, -0.1, 0.08, 0.02])
      stand.spin.forEach((_, i) => (stand.spin[i] = 0.4 + i))
    }
    const shade = cast(2), body = drawn(root)
    const onBody = near(body), onShade = near(shade)
    const stray = shade.filter((p) => !onBody(p)).length, bare = body.filter((p) => !onShade(p)).length
    assert.ok(stray < shade.length * 0.002, `${stray} of ${shade.length} points of the shadow stand off the truck`)
    assert.ok(bare < body.length * 0.002, `${bare} of ${body.length} points of the truck cast nothing`)
  }
})

test('see-through casings, guards taken off and an empty bed cast nothing', () => {
  const { root, stand, cast } = truck()
  const top = (points: Vector3[]) => Math.max(...points.map((p) => p.y)), front = (points: Vector3[]) => Math.max(...points.map((p) => p.z))
  const solid = cast(2)
  assert.ok(top(solid) > 2.8, `the cab casts: ${top(solid)}`)
  const ghost = cast(2, true), onSolid = near(drawn(root, true))
  assert.ok(ghost.length > 1000 && ghost.length < solid.length)
  assert.equal(ghost.filter((p) => !onSolid(p)).length, 0, 'points of a see-through casing')
  const onBed = (points: Vector3[]) => points.filter((p) => p.y > 1.5 && p.z < -1).length
  assert.ok(onBed(solid) > 0)
  assert.equal(onBed(cast(0)), 0, 'the ballast that is not there')
  stand.guards = false
  assert.ok(front(cast(0)) < front(solid) - 0.05, 'the bull bar that is not there')
  stand.guards = true
  assert.equal(cast(2).length, solid.length, 'everything back')
})

test('the shadow is one small draw: few copies, the eight wheels one shape', () => {
  const { shadow, root } = truck()
  const { mesh } = shadow, casters = castersOf(root)
  const kinds = new Set(Array.from({ length: mesh.instanceCount }, (_, i) => mesh.getGeometryIdAt(i)))
  const triangles = Array.from({ length: mesh.instanceCount }, (_, i) => mesh.getGeometryRangeAt(mesh.getGeometryIdAt(i))!.indexCount / 3).reduce((a, b) => a + b, 0)
  const before = casters.reduce((n, c) => n + c.mesh.geometry.attributes.position.count / 3, 0)
  assert.ok(casters.length > 90 && mesh.instanceCount <= 60, `${casters.length} meshes in ${mesh.instanceCount} copies`)
  assert.equal(mesh.instanceCount - kinds.size, 7, 'the wheels share a shape')
  assert.ok(triangles < before * 0.35, `${triangles} of ${before} triangles`)
  assert.ok(mesh.castShadow && mesh.layers.mask === 1 << SHADOW_LAYER, 'the cameras do not see it')
})
