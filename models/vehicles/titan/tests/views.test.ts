/**
 * Phase 11: the truck's working views, the parts that need no browser. Each view's bench (src/sim/bench.ts) is the test drive's
 * truck to the bit, so its numbers are the drive's; the Gearbox view's double clutch goes in and a careless shift does not;
 * the Driveline view's rollers let a wheel on ice spin until the locks hold it; the Air view's pedal empties the tanks and a
 * cold start fills them; the Suspension view's courses tilt and twist the truck while its crawl keeps it on its line; each view
 * shows its own part of the model; the stores open, publish and close.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from 'three'
import { ASPHALT, flatGround } from '@openteardown/drive/world/ground.ts'
import { Assist } from '../src/sim/assists.ts'
import { Bench, COURSE, courseHeight } from '../src/sim/bench.ts'
import { readBench } from '../src/sim/benchStore.ts'
import { BODY_STEP } from '../src/sim/contracts.ts'
import { Driver } from '../src/sim/driveHand.ts'
import { readout } from '../src/sim/driveStore.ts'
import { Truck } from '../src/sim/truck.ts'
import { GEARBOX } from '../src/spec.ts'
import { airView, drivelineView, engineView, gearboxView, steeringView, suspensionView } from '../src/sim/viewStores.ts'
import { airRole, drivelineRole, engineRole, gearboxRole, steeringRole, suspensionRole } from '../src/scene/benchRoles.ts'

const rpm = (w: number) => (w * 60) / (2 * Math.PI)

test("a view's bench is the test drive's truck: the same steps give the same state to the bit", () => {
  const b = new Bench({ assist: Assist.helped, gear: 0, parked: true })
  const truck = new Truck()
  const ground = flatGround(0)
  truck.reset(ground, 0, 2, Math.PI / 2, { gear: 0, running: true, parked: true, assist: Assist.helped })
  const driver = new Driver(Assist.helped)
  driver.takeFrom(truck)
  assert.deepEqual(truck.buffer, b.truck.buffer)
  // The same hands on both: off the spring brakes, + into the start gear, the accelerator held, frame by frame.
  const frames = (seconds: number) => {
    for (let k = 0; k < Math.round(seconds * 60); k++) {
      const n = b.step(1 / 60)
      driver.write(n * BODY_STEP, truck, truck.controls)
      for (let i = 0; i < n; i++) truck.step(ground)
    }
  }
  for (const d of [b.driver, driver]) d.togglePark()
  frames(1)
  b.driver.shift(1, b.truck)
  driver.shift(1, truck)
  frames(2)
  b.driver.keys.throttle = driver.keys.throttle = true
  frames(4)
  assert.ok(b.truck.speedKmh > 3, `${b.truck.speedKmh} km/h`)
  assert.deepEqual(Array.from(b.truck.buffer), Array.from(truck.buffer))
  // And its readout carries the drive's own.
  assert.deepEqual(readBench(b).drive, readout(truck))
})

test('the Gearbox view at Ultra Realistic: a double clutch goes in clean, a shift without one is refused', () => {
  const b = new Bench({ assist: Assist.ultra, gear: 0, parked: false })
  const t = b.truck, d = b.driver
  const run = (s: number, until?: () => boolean) => {
    for (let k = 0; k < s * 100; k++) {
      b.step(0.01)
      if (until?.()) return true
    }
    return false
  }
  // Clutch down a moment (the clutch brake stops the input shaft), into 1/5, away.
  d.keys.clutch = true
  run(1.5)
  d.slot(2, t)
  assert.ok(run(3, () => t.gearbox.main.engaged), 'first went in')
  assert.ok(Math.abs(t.gearbox.engagedAt) < 40, `at ${t.gearbox.engagedAt} rpm`)
  d.keys.clutch = false
  d.keys.throttle = true
  run(5)
  assert.ok(t.speedKmh > 5, `${t.speedKmh} km/h`)
  const ratio15 = Math.abs(t.gearbox.ratio)
  // Double clutch to 2/6: clutch in, neutral, clutch out; the revs fall; clutch in, into the slot.
  d.keys.throttle = false
  d.keys.clutch = true
  run(0.3)
  d.slot(0, t)
  run(0.3)
  d.keys.clutch = false
  // In neutral with the clutch up the engine's revs fall towards those of 2/6 at this speed (the meter reads only once the
  // lever heads for a slot): the driver watches the revs.
  // 2/6's revs at this road speed: 1/5's ratio times the step between them (the driver hears it).
  const ratio26 = ratio15 * GEARBOX.main[2] / GEARBOX.main[1]
  const want = () => Math.abs(t.gearbox.output) * ratio26 * 60 / (2 * Math.PI)
  assert.ok(run(3, () => Math.abs(t.rpm - want()) < 15), `revs came down to ${Math.round(want())}: ${t.rpm}`)
  // Clutch in most of the way: not to the floor, where the clutch brake would stop the input shaft on the move.
  d.touch.clutch = 0.85
  d.slot(3, t)
  assert.ok(run(3, () => t.gearbox.main.engaged), `2/6 went in (match ${t.gearbox.match} rpm)`)
  assert.equal(t.gearbox.main.gear, 3)
  assert.ok(Math.abs(t.gearbox.engagedAt) < 40, `at ${t.gearbox.engagedAt} rpm`)
  // Into 3/7 with the accelerator down and no clutch: the lever comes out of 2/6 but 3/7 will not go in.
  d.touch.clutch = 0
  d.keys.throttle = true
  run(2)
  d.slot(4, t)
  run(2)
  assert.ok(!(t.gearbox.main.engaged && (t.gearbox.main.gear as number) === 4), '3/7 refused')
  assert.ok(Math.abs(t.gearbox.match) > 150, `far apart: ${t.gearbox.match} rpm`)
})

test('the Driveline view: on rollers a wheel on ice spins with the locks out; the longitudinal locks hold it', () => {
  const spin = (locks: number) => {
    const b = new Bench({ assist: Assist.helped, gear: 0, parked: false, frontDrive: 1 })
    b.ground.setGrip(4, 0.1)
    b.driver.sw.locks = locks
    b.step(1)
    b.driver.toGear(1, b.truck)
    b.step(2)
    b.driver.keys.throttle = true
    for (let i = 0; i < 30; i++) b.step(0.1)
    const w = Array.from({ length: 8 }, (_, i) => rpm(b.truck.driveline.wheelSpeed(i)))
    return { iced: w[4], others: Math.max(...w.filter((_, i) => i !== 4)), kmh: b.truck.speedKmh, lamps: b.truck.driveline.lockLamps }
  }
  const open = spin(0), locked = spin(1)
  assert.ok(open.iced > 4 * open.others, `open: ${JSON.stringify(open)}`)
  assert.ok(Math.abs(locked.iced - locked.others) < 2, `locked: ${JSON.stringify(locked)}`)
  assert.ok(locked.kmh > open.kmh, `the truck goes better locked: ${locked.kmh} against ${open.kmh}`)
  assert.notEqual(locked.lamps, 0)
  // The grip is the wheel's own: the others are dry asphalt.
  const b = new Bench({ assist: Assist.helped })
  b.ground.setGrip(4, 0.1)
  assert.equal(b.ground.grips[4].peak, ASPHALT.peak * 0.1)
  assert.equal(b.ground.grips[5].peak, ASPHALT.peak)
})

test('the Air view: the pedal pumped with the engine off empties the tanks; a cold start fills them', () => {
  const b = new Bench({ assist: Assist.helped, gear: 0, parked: true })
  const t = b.truck, d = b.driver
  d.ignition(true, true)
  d.ignition(false, false)
  b.step(1)
  assert.ok(!t.engine.running)
  for (let i = 0; i < 10; i++) {
    d.keys.brake = true
    for (let k = 0; k < 7; k++) b.step(0.1)
    d.keys.brake = false
    for (let k = 0; k < 5; k++) b.step(0.1)
  }
  assert.ok(t.air.frontService < 5.5, `${t.air.frontService} bar`)
  assert.ok(t.air.lowWarning)
  const cold = new Bench({ assist: Assist.helped, gear: 0, parked: true, startCold: true })
  const p0 = cold.truck.air.frontService
  for (let k = 0; k < 300; k++) cold.step(0.1)
  assert.ok(cold.truck.air.frontService > p0 + 0.5, `${p0} → ${cold.truck.air.frontService} bar in 30 s`)
  assert.ok(cold.truck.brakes.springLamp, 'the spring brakes still on')
})

test('the Suspension view: the ramp tilts the truck, the twist ramp works the axles against each other, the crawl keeps its line', () => {
  // The courses: level outside their stretch, the ramp under the left (west) wheels only, the twist left and right in turn.
  assert.equal(courseHeight('ramp', -1, 2), 0)
  assert.ok(courseHeight('ramp', -1, 18) > 0.39 && courseHeight('ramp', 1, 18) === 0)
  assert.equal(courseHeight('ramp', -1, 18 + COURSE.period), courseHeight('ramp', -1, 18))
  assert.ok(courseHeight('twist', -1, 8.25) > 0.29 && courseHeight('twist', 1, 8.25) === 0)
  assert.ok(courseHeight('twist', 1, 12.75) > 0.29 && courseHeight('twist', -1, 12.75) === 0)
  for (const course of ['ramp', 'twist'] as const) {
    const b = new Bench({ assist: Assist.helped, gear: 0, parked: false, course, frontDrive: 1 })
    let tilt = 0, twist = 0, off = 0
    for (let i = 0; i < 450; i++) {
      b.crawl(3)
      b.step(0.1)
      const ch = b.truck.chassis
      tilt = Math.max(tilt, ch.tilt)
      twist = Math.max(twist, Math.abs(ch.axles.roll[0] - ch.axles.roll[3]))
      off = Math.max(off, Math.abs(ch.pos[0] - b.start0[0]))
    }
    assert.ok(b.travel > 30, `${course}: ${b.travel} m`)
    assert.ok(off < 0.3, `${course}: ${off} m off its line`)
    if (course === 'ramp') assert.ok(tilt > 10 * Math.PI / 180, `ramp tilt ${tilt * 57.3}°`)
    else assert.ok(twist > 5 * Math.PI / 180, `twist ${twist * 57.3}°`)
    assert.ok(tilt < 25 * Math.PI / 180)
  }
})

test('each view shows its own part of the model, the cases see-through', () => {
  // A small tree with the model's names (phase 8).
  const node = (name: string, ...children: Object3D[]) => {
    const o = new Object3D()
    o.name = name
    for (const c of children) o.add(c)
    return o
  }
  const tyre = node('Tyre_3L'), drum = node('Drum_3L'), mudguard = node('Mudguard_3L'), housing = node('AxleHousing_3')
  const case_ = node('GearboxCase'), collar = node('CollarMain_12'), block = node('EngineBlock'), tanks = node('AirTanks'), beam = node('Beam_L')
  node('Titan', node('Engine', block), node('Gearbox', case_, collar), node('Axle_3', housing, mudguard, node('Wheel_3L', drum, tyre)), tanks, beam)
  // The Engine view: the whole line, its housings see-through. The Steering view: the front wheels only.
  for (const [o, want] of [[block, 'casing'], [collar, 'part'], [case_, 'casing'], [tyre, 'casing'], [tanks, null], [beam, null]] as const) assert.equal(engineRole(o), want, o.name)
  const front = node('Tyre_1L'), arm = node('KnuckleBody_1L'), shoe = node('ShoeA_1L')
  node('Titan', node('Knuckle_1L', arm, node('Wheel_1L', front, shoe)))
  for (const [o, want] of [[front, 'casing'], [arm, 'part'], [shoe, null], [tyre, null], [block, null], [node('SteeringWorm'), 'part'], [node('SteeringBox'), 'casing']] as const) assert.equal(steeringRole(o), want, o.name)
  assert.equal(gearboxRole(collar), 'part')
  assert.equal(gearboxRole(case_), 'casing')
  assert.equal(gearboxRole(block), null)
  assert.equal(gearboxRole(tyre), null)
  assert.equal(drivelineRole(tyre), 'casing') // its hub's reduction gears show through
  assert.equal(drivelineRole(housing), 'casing')
  assert.equal(drivelineRole(case_), 'casing')
  assert.equal(drivelineRole(tanks), null)
  assert.equal(airRole(drum), 'casing') // the shoes show through
  assert.equal(airRole(tyre), 'casing')
  assert.equal(airRole(tanks), 'part')
  assert.equal(suspensionRole(beam), 'part')
  assert.equal(suspensionRole(tyre), 'part')
  assert.equal(suspensionRole(mudguard), null)
  assert.equal(suspensionRole(collar), null)
})

test("the views' stores open a bench, publish its readout, change options and close", () => {
  for (const v of [engineView, steeringView, gearboxView, drivelineView, airView, suspensionView]) {
    const s = () => v.useStore.getState()
    assert.equal(v.bench(), null)
    s().open()
    assert.ok(s().active && v.bench())
    for (let k = 0; k < 5; k++) v.bench()!.step(0.1)
    s().publish()
    assert.ok(s().readout && s().readout!.time > 0.45, `${s().readout?.time}`)
    s().close()
    assert.equal(v.bench(), null)
    assert.equal(s().active, false)
  }
  // The Gearbox view starts at Ultra Realistic; changing the help changes the driver, not the truck.
  const g = gearboxView.useStore.getState()
  assert.equal(g.options.assist, Assist.ultra)
  g.open()
  const truck = gearboxView.bench()!.truck
  gearboxView.useStore.getState().setOption('assist', Assist.helped)
  assert.equal(gearboxView.bench()!.truck, truck)
  assert.equal(gearboxView.bench()!.driver.sw.assist, Assist.helped)
  // A new course is a new truck on it.
  const sv = suspensionView.useStore.getState()
  sv.open()
  sv.setOption('course', 'ramp')
  assert.equal(suspensionView.bench()!.ground.course, 'ramp')
  sv.close()
  gearboxView.useStore.getState().setOption('assist', Assist.ultra)
  gearboxView.useStore.getState().close()
})
