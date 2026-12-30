/**
 * Task 13 phase 1: the steering as drawn. The exported model (model.glb) is posed by the test drive's own poser
 * (src/scene/truckPose.ts) at 41 steering positions with the front axles level, raised, dropped and twisted: every link of the
 * linkage ends within 1 mm of its ball joints, the road wheels stand within 0.5° of where the physics has them, and the
 * steering wheel turns about its column, to the left for left. The model's joints are the ones spec.ts gives.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Euler, Group, Object3D, Quaternion, Vector3 } from 'three'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { TruckPoser } from '../src/scene/truckPose.ts'
import { BODY_STEP } from '../src/sim/contracts.ts'
import { LINK_LENGTH, SteeringLinkage } from '../src/sim/linkage.ts'
import { LOCK_TURNS, wheelAngles } from '../src/sim/steering.ts'
import { Truck } from '../src/sim/truck.ts'
import { LINKAGE, STEERING } from '../src/spec.ts'
import { readGlb, sceneOf, verticesOf } from './helpers/modelFile.ts'

const DEG = 180 / Math.PI
const file = readGlb('model.glb')

/** The model with its poser, and a truck whose steering and front axles stand where they are put. */
function posed() {
  const root = sceneOf(file.gltf)
  const poser = new TruckPoser(root)
  const truck = new Truck()
  truck.reset(flatGround(0), 0, 2, 0, { gear: 0, running: true, parked: true })
  const steerAngle = new Float64Array(8)
  const axles = { heave: new Float64Array(4), roll: new Float64Array(4) }
  let handwheel = 0
  const chassis = Object.create(truck.chassis, { steerAngle: { value: steerAngle }, axles: { value: axles }, handwheel: { get: () => handwheel } })
  const stand = Object.create(truck, { chassis: { value: chassis } }) as Truck
  return {
    root,
    steerAngle,
    pose(sigma: number, [h1, r1, h2, r2]: readonly number[]) {
      handwheel = sigma * LOCK_TURNS
      wheelAngles(sigma, steerAngle)
      axles.heave[0] = h1; axles.roll[0] = r1; axles.heave[1] = h2; axles.roll[1] = r2
      poser.pose(stand, 0, 0)
      root.updateMatrixWorld(true)
    },
  }
}

const node = (root: Object3D, name: string) => {
  const n = root.getObjectByName(name)
  assert.ok(n, `no node ${name}`)
  return n
}
const at = (root: Object3D, name: string) => node(root, name).getWorldPosition(new Vector3())

/** Heave, m, and roll, rad, of axles 1 and 2: level; both up, both down, one of each; twisted the same way and opposite ways. */
const PLACES = [
  [0, 0, 0, 0], [0.075, 0, 0.075, 0], [-0.12, 0, -0.12, 0], [0.075, 0, -0.12, 0],
  [0, 0.12, 0, 0.12], [0, 0.12, 0, -0.12], [0, -0.156, 0, 0.156], [0.05, 0.1, -0.08, -0.1],
] as const
const LINKS = ['DragLink_1', 'RelayLink', 'DragLink_2', 'TieRod_1', 'TieRod_2']

test('every steering link meets both its ball joints within 1 mm, whatever the steering and the axles do', () => {
  const m = posed()
  let worst = 0, where = ''
  for (const place of PLACES) {
    for (let k = -20; k <= 20; k++) {
      m.pose(k / 20, place)
      for (const name of LINKS) {
        const link = node(m.root, name), { ends, length } = link.userData as { ends: [string, string]; length: number }
        const gaps = [
          link.getWorldPosition(new Vector3()).distanceTo(at(m.root, ends[0])),
          link.localToWorld(new Vector3(0, length, 0)).distanceTo(at(m.root, ends[1])),
        ]
        for (const g of gaps) if (g > worst) { worst = g; where = `${name} at ${k / 20}, ${place}` }
      }
    }
  }
  assert.ok(worst < 1e-3, `${(worst * 1000).toFixed(2)} mm: ${where}`)
})

test('the road wheels are drawn within half a degree of where they are felt', () => {
  const link = new SteeringLinkage(), felt = new Float64Array(8)
  let worst = 0
  for (const place of PLACES) {
    for (let k = -20; k <= 20; k++) {
      wheelAngles(k / 20, felt)
      link.solve(felt, ...place)
      for (let i = 0; i < 4; i++) worst = Math.max(worst, Math.abs(link.knuckle[i] - felt[i]) * DEG)
    }
  }
  assert.ok(worst < 0.5, `${worst.toFixed(2)}°`)
})

test('the relay link, drawn as long as its arms are apart, changes by under 6 mm with the axles level and 2 cm at most', () => {
  const link = new SteeringLinkage(), felt = new Float64Array(8)
  const change = (place: readonly [number, number, number, number]) => {
    let most = 0
    for (let k = -20; k <= 20; k++) {
      wheelAngles(k / 20, felt)
      link.solve(felt, ...place)
      most = Math.max(most, Math.abs(link.relayLength - LINK_LENGTH.relay))
    }
    return most * 1000
  }
  const level = change(PLACES[0]), most = Math.max(...PLACES.map(change))
  assert.ok(level < 6, `${level.toFixed(1)} mm level`)
  assert.ok(most < 20, `${most.toFixed(1)} mm at most`)
})

test('the steering wheel turns about its column, to the left for left', () => {
  const m = posed()
  const wheel = node(m.root, 'SteeringWheel')
  m.pose(0, PLACES[0])
  // The column's direction from its own vertices: the way they spread most (it is round, so that is its axis).
  const column = node(m.root, 'SteeringColumn')
  const points = verticesOf(file, 'SteeringColumn').map((p) => column.localToWorld(p))
  const middle = points.reduce((s, p) => s.add(p), new Vector3()).divideScalar(points.length)
  const along = new Vector3(0, 1, -0.5).normalize()
  for (let i = 0; i < 60; i++) {
    const next = new Vector3()
    for (const p of points) {
      const d = p.clone().sub(middle)
      next.addScaledVector(d, d.dot(along))
    }
    along.copy(next.normalize())
  }
  assert.ok(along.y > 0, 'up towards the driver')
  // What the wheel turns about, from its pose at two positions a little apart; the rim's top, seen by the driver, goes left.
  const rest = wheel.getWorldQuaternion(new Quaternion())
  const top = new Vector3(0, 1, 0).addScaledVector(along, -along.y).normalize()
  m.pose(0.05, PLACES[0])
  const turn = wheel.getWorldQuaternion(new Quaternion()).multiply(rest.clone().invert())
  const angle = 2 * Math.acos(Math.min(1, Math.abs(turn.w)))
  const axis = new Vector3(turn.x, turn.y, turn.z).multiplyScalar(Math.sign(turn.w)).normalize()
  assert.ok(Math.acos(Math.min(1, axis.dot(along))) * DEG < 0.5, `${(Math.acos(Math.min(1, axis.dot(along))) * DEG).toFixed(2)}° off its column`)
  assert.ok(Math.abs(angle - 0.05 * STEERING.turnsLockToLock * Math.PI) < 1e-3, `${angle} rad`)
  assert.ok(top.clone().applyQuaternion(turn).sub(top).x > 0.1, 'left is +X')
  // And the centre stays put all the way round.
  const centre = at(m.root, 'SteeringWheel')
  for (const s of [-1, -0.4, 0.7, 1]) {
    m.pose(s, PLACES[0])
    assert.ok(at(m.root, 'SteeringWheel').distanceTo(centre) < 1e-6)
  }
})

test('a part the viewer had jumped out of its assembly goes home as a view takes the truck, and drives there', () => {
  const root = sceneOf(file.gltf), parts = ['SteeringWheel', 'Beam_L', 'Door_L'].map((name) => node(root, name))
  const homes = parts.map((o) => (o.userData.home = o.position.clone()) as Vector3)
  for (const o of parts) o.position.add(new Vector3(0.4, -0.1, 0.12))
  const poser = new TruckPoser(root), truck = new Truck()
  truck.reset(flatGround(0), 0, 2, 0, { gear: 0, running: true, parked: true })
  poser.pose(truck, 0, 0)
  parts.forEach((o, i) => assert.ok(o.position.distanceTo(homes[i]) < 0.01, `${o.name} stands ${o.position.distanceTo(homes[i])} m off`))
  poser.dispose()
  parts.forEach((o, i) => assert.ok(o.position.distanceTo(homes[i]) < 1e-9, `${o.name} is left ${o.position.distanceTo(homes[i])} m off`))
})

test('on a slope every part stands in the truck as it does on the level: a link is not turned about its length', () => {
  const { root, pose } = posed(), tilt = new Group()
  tilt.add(root)
  const places = () => {
    pose(0.4, PLACES[7])
    const all = new Map<string, number[]>()
    root.traverse((o) => { if (o.name) all.set(o.name, o.matrix.toArray()) })
    return all
  }
  const level = places()
  tilt.quaternion.setFromEuler(new Euler(0.35, 0, 0.25))
  tilt.position.set(0.1, 0.2, 0)
  tilt.updateMatrixWorld(true)
  const off = [...places()].filter(([name, m]) => m.some((x, i) => Math.abs(x - level.get(name)![i]) > 1e-5)).map(([name]) => name)
  assert.deepEqual(off, [])
})

test("the model's joints are spec.ts LINKAGE's", () => {
  const root = sceneOf(file.gltf)
  const joints: [string, readonly number[]][] = [
    ['PitmanArm', LINKAGE.pitman], ['PitmanLow', LINKAGE.pitmanDrag], ['PitmanHigh', LINKAGE.pitmanRelay],
    ['RelayLever', LINKAGE.relay], ['RelayHigh', LINKAGE.relayIn], ['RelayLow', LINKAGE.relayDrag],
    ['DragBall_1', LINKAGE.dragBall[0]], ['DragBall_2', LINKAGE.dragBall[1]], ['TieArm_1L', LINKAGE.tieBall[0]], ['TieArm_2L', LINKAGE.tieBall[1]],
  ]
  for (const [name, p] of joints) {
    const d = at(root, name).distanceTo(new Vector3(p[0], p[1], p[2]))
    assert.ok(d < 5e-4, `${name}: ${(d * 1000).toFixed(2)} mm`)
  }
})

test('the engine, gearbox and propshafts are drawn turning one way, the flywheel at the crank angle', () => {
  const root = sceneOf(file.gltf)
  for (const o of sceneOf(readGlb('insides.glb').gltf).children.slice()) node(root, String(o.userData.under)).attach(o)
  root.updateMatrixWorld(true)
  const poser = new TruckPoser(root), truck = new Truck(), ground = flatGround(0)
  // Rolling in 8L, a direct gear or near it, so every shaft turns forward.
  truck.reset(ground, 0, 2, 0, { gear: 17, kmh: 60, running: true, parked: false })
  for (let k = 0; k < 20; k++) truck.step(ground)
  poser.pose(truck, 0, 0)
  root.updateMatrixWorld(true)
  const names = ['InputShaft', 'Mainshaft', 'OutputShaft', 'Prop_1_Front', 'Prop_1_Rear', 'Prop_4_Front', 'Prop_4_Rear']
  const before = names.map((n) => node(root, n).getWorldQuaternion(new Quaternion()))
  truck.step(ground) // the shafts behind the gearbox turn with the wheels, so the truck itself moves on
  poser.pose(truck, BODY_STEP, 0)
  root.updateMatrixWorld(true)
  names.forEach((n, i) => {
    const turn = node(root, n).getWorldQuaternion(new Quaternion()).multiply(before[i].clone().invert())
    assert.ok(turn.z * Math.sign(turn.w) < -1e-3, `${n} turns about −Z: ${turn.z * Math.sign(turn.w)}`)
  })
  // The flywheel's mark stands where the crank does, clockwise from the top seen from the front: to +X.
  const mark = new Vector3(0, 1, 0).applyQuaternion(node(root, 'Flywheel').getWorldQuaternion(new Quaternion()))
  assert.ok(Math.hypot(mark.x - Math.sin(truck.engine.crank), mark.y - Math.cos(truck.engine.crank)) < 1e-6)
})
