/**
 * The cab's instruments and switches (TRUCK_REVAMP.md 4.5) with no browser: the dials cover what the truck does, each needle
 * stands where its dial's printed number is, the tell-tales and the screen say what the truck is doing, every switch by hand
 * does what its key does, and the model has a place for each of them.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, PerspectiveCamera } from 'three'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { Assist } from '../src/sim/assists.ts'
import { BODY_STEP } from '../src/sim/contracts.ts'
import { DIAL_IDS, DIALS, dialShare, dialValue, screenLines, TELL_TALES, tellTales, type TellTale } from '../src/sim/dash.ts'
import { Driver } from '../src/sim/driveHand.ts'
import { LAMP, newLevels, truckLevels } from '../src/sim/lamps.ts'
import { Truck } from '../src/sim/truck.ts'
import { SYMBOL_PATHS } from '../src/ui/symbolPaths.ts'
import { CAB_SWITCHES, CabTouch } from '../src/scene/cabTouch.ts'
import { AIR, ENGINE } from '../src/spec.ts'
import { readGlb } from './helpers/modelFile.ts'

const parked = (assist: number = Assist.helped) => {
  const truck = new Truck()
  truck.reset(FLAT, 0, 0, Math.PI / 2, { gear: 0, running: true, parked: true, assist })
  const driver = new Driver(assist)
  driver.takeFrom(truck)
  return { truck, driver }
}
const FLAT = flatGround(0)
const run = (truck: Truck, driver: Driver, seconds: number) => {
  for (let i = 0; i < seconds / BODY_STEP; i++) {
    driver.write(BODY_STEP, truck, truck.controls)
    truck.step(FLAT)
  }
}
const lit = (t: Truck) => {
  const bits = tellTales(t, truckLevels(t, false, newLevels()) ?? newLevels())
  return new Set<TellTale>(TELL_TALES.filter((_, i) => bits & (1 << i)).map((s) => s.id))
}

test('each dial covers what the truck does, and its needle stands at the printed number', () => {
  for (const id of DIAL_IDS) {
    const d = DIALS[id]
    assert.ok(Number.isInteger((d.to - d.from) / d.step), `${id}: the last number is the end of the sweep`)
    for (const [from, to] of d.bands) assert.ok(from >= d.from && to <= d.to && from < to, `${id}: band ${from} to ${to}`)
    assert.equal(dialShare(id, d.from), 0)
    assert.equal(dialShare(id, d.to), 1)
    assert.equal(dialShare(id, d.to * 2), 1, `${id}: against its stop`)
    assert.ok(Math.abs(dialShare(id, (d.from + d.to) / 2) - 0.5) < 1e-12)
  }
  assert.ok(DIALS.Rpm.to > ENGINE.cutRpm && DIALS.AirFront.to >= AIR.lowWarning)
  const { truck } = parked()
  assert.equal(dialValue('Rpm', truck), truck.rpm)
  for (const id of DIAL_IDS) {
    const v = dialValue(id, truck)
    assert.ok(v >= DIALS[id].from && v <= DIALS[id].to, `${id} reads ${v}`)
  }
})

test('the tell-tales: parked, then lamps, locks and front drive, then the key off', () => {
  const { truck, driver } = parked()
  run(truck, driver, 0.2)
  assert.deepEqual([...lit(truck)], ['park'])
  driver.setHead(3)
  driver.toggleLamp(LAMP.fog)
  driver.toggleLamp(LAMP.work)
  driver.sw.locks = 1
  driver.toggleFront()
  run(truck, driver, 1)
  const on = lit(truck)
  for (const id of ['side', 'dipped', 'fog', 'work', 'park', 'locks', 'front'] as const) assert.ok(on.has(id), `${id} is lit`)
  for (const id of ['main', 'air', 'oil', 'charge', 'abs', 'turnL'] as const) assert.ok(!on.has(id), `${id} is dark`)
  driver.sw.key = 0
  run(truck, driver, 3)
  const off = lit(truck)
  assert.ok(!off.has('oil') && !off.has('charge') && !off.has('locks'), 'nothing of the engine\'s with the key off')
  assert.equal(screenLines(truck), null, 'the screen is dark')
  driver.sw.key = 1
  run(truck, driver, 0.1)
  assert.ok(lit(truck).has('oil') && lit(truck).has('charge'), 'oil and charge with the key on and the engine stopped')
  assert.equal(screenLines(truck)?.note, 'START')
})

test('the screen says the gear, what is chosen and what to know', () => {
  const { truck, driver } = parked()
  run(truck, driver, 0.1)
  assert.deepEqual(screenLines(truck), { gear: 'N', chosen: 'LOW D', note: 'PARKED', warn: false })
  driver.toggleRange(truck)
  driver.toggleSplit()
  driver.togglePark()
  run(truck, driver, 1)
  assert.equal(screenLines(truck)?.chosen, 'HIGH OD')
  assert.equal(screenLines(truck)?.note, '')
})

test('every tell-tale has its symbol, and there is room for each in the bits', () => {
  assert.ok(TELL_TALES.length <= 31)
  assert.equal(new Set(TELL_TALES.map((s) => s.id)).size, TELL_TALES.length)
  for (const s of TELL_TALES) assert.ok(SYMBOL_PATHS[s.symbol], s.symbol)
})

test('every switch in the cab is a node, turns its own control once, and says so', () => {
  const names = new Set(readGlb('model.glb').gltf.nodes.map((n) => n.name))
  for (const s of CAB_SWITCHES) {
    assert.ok(names.has(s.node), s.node)
    const { truck, driver } = parked()
    const before = { ...driver.sw }
    const said = s.work(driver, truck)
    const changed = Object.keys(before).filter((k) => before[k as keyof typeof before] !== driver.sw[k as keyof typeof before])
    assert.equal(changed.length, 1, `${s.node} changed ${changed}`)
    assert.ok(said.length > 4 && !said.includes('undefined'), said)
  }
  assert.equal(new Set(CAB_SWITCHES.map((s) => s.node)).size, CAB_SWITCHES.length)
})

test('a finger finds the nearest switch, and none out of reach or behind the driver', async () => {
  const { BoxGeometry, Group, Mesh } = await import('three')
  const root = new Group()
  const put = (name: string, x: number, z: number) => {
    const g = new Group()
    g.name = name
    g.position.set(x, 0, z)
    g.add(new Mesh(new BoxGeometry(0.05, 0.05, 0.01)))
    root.add(g)
  }
  put('Switch_fog', -0.05, -1)
  put('Switch_work', 0.05, -1)
  put('HandValve', 0, 1)
  root.updateMatrixWorld(true)
  const camera = new PerspectiveCamera(60, 1, 0.05, 100)
  camera.matrixWorldInverse.copy(new Matrix4())
  const touch = new CabTouch(root), px = 500 / Math.tan(Math.PI / 6)
  assert.equal(touch.near(500 - 0.05 * px, 500, 1000, 1000, camera, 24)?.node, 'Switch_fog')
  assert.equal(touch.near(500 + 0.04 * px, 510, 1000, 1000, camera, 24)?.node, 'Switch_work')
  assert.equal(touch.near(500, 500, 1000, 1000, camera, 24), null, 'between two, out of reach of both')
})
