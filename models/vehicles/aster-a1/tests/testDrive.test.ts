import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { BRAKE_HEAT, fade, TestDrive } from '../src/sim/testDrive.ts'
import { Drivetrain, type Gear } from '../src/sim/drivetrain.ts'
import { turningCircle } from '../src/sim/steering.ts'
import { FAN_ON } from '../src/sim/cooling.ts'
import { ASPHALT, flatGround, type Ground } from '@openteardown/drive/world/ground.ts'

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] =
  JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
/** The vehicle's geometry, read from model.glb's node extras as a rig reads it from the loaded model. */
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const NORTH = Math.PI / 2

const ground = (height: (x: number, y: number) => number): Ground =>
  ({ height, surface: () => ASPHALT, inSea: () => false, solidsNear: () => [] })
/** A plane rising northwards at `grade` (0.15 = 15 %). */
const grade = (g: number) => ground((_x, y) => g * y)

/** Starts the engine with the clutch down and the brake on, and selects a gear. */
function started(car: TestDrive, gear: Gear) {
  car.inputs.clutch = 1
  car.inputs.brake = 0.6
  car.ignition()
  car.advance(2.5)
  assert.equal(car.frame.engine, 'running')
  if (gear !== 'N') assert.ok(car.selectGear(gear))
}

/** A driver's left foot: lets the clutch up while holding the revs near `rpm` until it bites fully. */
function feedClutch(car: TestDrive, rpm: number, dt: number) {
  const err = (car.drivetrain.rpm - rpm) / 1000
  car.inputs.clutch = Math.max(0, Math.min(1, car.inputs.clutch - err * 1.5 * dt - (car.drivetrain.rpm > rpm ? 0.05 * dt : 0)))
}

/** Full throttle from rest on a grade in a gear, feeding the clutch in at 2800 rpm; returns how far up it got. */
function climb(g: number, gear: Gear, seconds: number) {
  const car = new TestDrive(geometry, grade(g), { heading: NORTH })
  started(car, gear)
  car.inputs.clutch = 0.75
  const y0 = car.frame.position[1]
  let best = 0
  for (let t = 0; t < seconds; t += 0.01) {
    if (t > 0.3) car.inputs.brake = 0
    car.inputs.throttle = 1
    feedClutch(car, 2800, 0.01)
    car.update(0.01)
    best = Math.max(best, car.frame.position[1] - y0)
  }
  return { car, best, end: car.frame.position[1] - y0 }
}

test('parked on the 15 % ramp with the brake on, the car creeps less than 1 cm in 10 s', () => {
  const car = new TestDrive(geometry, grade(0.15), { heading: NORTH })
  car.inputs.brake = 0.5
  car.advance(1)
  const [x, y, z] = car.frame.position
  car.advance(10)
  const moved = Math.hypot(car.frame.position[0] - x, car.frame.position[1] - y, car.frame.position[2] - z)
  assert.ok(moved < 0.01, `crept ${(moved * 1000).toFixed(2)} mm`)
  assert.ok(Math.abs(car.frame.slope - 15) < 0.2, `slope ${car.frame.slope.toFixed(1)} %`)
  // Facing downhill too.
  const down = new TestDrive(geometry, grade(-0.15), { heading: NORTH })
  down.inputs.brake = 0.5
  down.advance(1)
  const y1 = down.frame.position[1]
  down.advance(10)
  assert.ok(Math.abs(down.frame.position[1] - y1) < 0.01)
})

test('set down in neutral without the brake, the car stays put on the flat and on 0.5 %, and rolls off 2 %', () => {
  /** How far the car-frame origin moves over the ground: in the first 0.5 s (settling) and the 10 s after. */
  const parked = (g: number, heading: number) => {
    const car = new TestDrive(geometry, grade(g), { heading })
    const p0 = Array.from(car.frame.position)
    car.advance(0.5)
    const p1 = Array.from(car.frame.position)
    car.advance(10)
    const p2 = car.frame.position
    return { settle: Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), roll: Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) }
  }
  // Flat: the tyres' normals once leant back 0.05 mrad (the contact angle's parabola fit) and it rolled 1 mm/s.
  for (const heading of [NORTH, 0, 2.3]) {
    const { settle, roll } = parked(0, heading)
    assert.ok(settle + roll < 0.005 && roll < 0.001, `flat, heading ${heading}: settled ${(settle * 1000).toFixed(2)} mm, rolled ${(roll * 1000).toFixed(2)} mm`)
  }
  // 0.5 % (the yard's fall), either way: rolling resistance (1.2 % on asphalt) holds it once the tread has taken the slope.
  for (const g of [0.005, -0.005]) {
    const { settle, roll } = parked(g, NORTH)
    assert.ok(settle < 0.002 && roll < 0.002, `${g * 100} %: settled ${(settle * 1000).toFixed(2)} mm, rolled ${(roll * 1000).toFixed(2)} mm`)
  }
  // 2 %, past the rolling resistance: it really rolls away downhill.
  const steep = new TestDrive(geometry, grade(0.02), { heading: NORTH })
  const y0 = steep.frame.position[1]
  steep.advance(10)
  assert.ok(steep.frame.position[1] - y0 < -1, `2 %: moved ${(steep.frame.position[1] - y0).toFixed(2)} m`)
})

test('at full throttle from rest the car makes 22 % in first, and fails in second and third', () => {
  const first = climb(0.22, 1, 20)
  assert.ok(first.end > 80, `first gear: ${first.end.toFixed(0)} m up the slope`)
  assert.equal(first.car.frame.engine, 'running')
  for (const gear of [2, 3] as const) {
    const { best, end } = climb(0.22, gear, 12)
    assert.ok(best < 1 && end < 0, `gear ${gear}: got ${best.toFixed(2)} m, ended ${end.toFixed(1)} m`)
  }
})

test('dumping the clutch in third stalls the engine', () => {
  const car = new TestDrive(geometry, flatGround(), { heading: NORTH })
  started(car, 3)
  car.inputs.brake = 0
  car.inputs.clutch = 0
  const kinds: string[] = []
  for (let t = 0; t < 2; t += 0.01) {
    car.update(0.01)
    for (const e of car.frame.events) kinds.push(e.kind)
  }
  assert.equal(car.frame.engine, 'off')
  assert.ok(kinds.includes('stall'))
})

test('at walking pace on full lock the turning circle is turningCircle() within 5 %', () => {
  const car = new TestDrive(geometry, flatGround(), { heading: NORTH })
  car.inputs.steer = 1
  car.advance(1.5)
  car.setSpeed(1.4)
  car.advance(0.5)
  // The outer (right) front wheel's contact point, over a third of a circle.
  const path: number[][] = []
  for (let i = 0; i < 400; i++) {
    car.advance(0.01)
    const cp = car.vehicle.contactPoint
    path.push([cp[3], cp[4]])
  }
  const [a, b, c] = [path[0], path[200], path[399]]
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]))
  const ux = ((a[0] ** 2 + a[1] ** 2) * (b[1] - c[1]) + (b[0] ** 2 + b[1] ** 2) * (c[1] - a[1]) + (c[0] ** 2 + c[1] ** 2) * (a[1] - b[1])) / d
  const uy = ((a[0] ** 2 + a[1] ** 2) * (c[0] - b[0]) + (b[0] ** 2 + b[1] ** 2) * (a[0] - c[0]) + (c[0] ** 2 + c[1] ** 2) * (b[0] - a[0])) / d
  const circle = 2 * Math.hypot(a[0] - ux, a[1] - uy)
  const want = turningCircle(geometry.steering, car.frame.steering)
  assert.ok(Math.abs(circle / want - 1) < 0.05, `drove a ${circle.toFixed(2)} m circle, geometry gives ${want.toFixed(2)} m`)
  assert.ok(car.frame.speedKmh > 2 && car.frame.speedKmh < 7, 'at walking pace')
  assert.ok(car.frame.steering.left > car.frame.steering.right, 'the inner wheel turns more')
})

test('with one front wheel in the air, the open differential spins it and the car does not move off', () => {
  // A side slope falling to the car's left keeps it on three wheels; a pit under the front right wheel.
  const run = (pit: boolean) => {
    const g = ground((x, y) => 0.5 * x - (pit && x > 0.2 && x < 2 && y > 0.5 && y < 2.3 ? 1 : 0))
    const car = new TestDrive(geometry, g, { heading: NORTH })
    started(car, 1)
    const loads = [...car.frame.load]
    car.inputs.brake = 0
    car.inputs.clutch = 0.75
    const [x, y] = car.frame.position
    let fastest = 0
    for (let t = 0; t < 4; t += 0.01) {
      car.inputs.throttle = 0.5
      feedClutch(car, 2000, 0.01)
      car.update(0.01)
      fastest = Math.max(fastest, car.frame.wheelSpeed[1])
    }
    return { car, loads, fastest, moved: Math.hypot(car.frame.position[0] - x, car.frame.position[1] - y) }
  }
  const lifted = run(true)
  assert.equal(lifted.loads[1], 0, 'front right wheel off the ground')
  assert.ok(lifted.fastest > 20, `it spins up to ${lifted.fastest.toFixed(1)} rad/s`)
  assert.ok(Math.abs(lifted.car.frame.wheelSpeed[0]) < 0.5, 'the loaded front wheel hardly turns')
  // It creeps until the hanging wheel meets the pit's far wall (0.65 m since task 10 phase 4, when the tyres' push on the
  // slope stopped turning the body about the wheel centres and the rear loads moved; 0.07 m before), and goes no further.
  assert.ok(lifted.moved < 1, `moved ${lifted.moved.toFixed(2)} m`)
  // The same slope with the wheel down: it drives off.
  const down = run(false)
  assert.ok(down.loads[1] > 1000)
  assert.ok(down.moved > 2, `with all four down it moved ${down.moved.toFixed(1)} m`)
})

test('from 100 km/h on asphalt with ABS the car stops in 40-46 m', () => {
  const car = new TestDrive(geometry, flatGround(), { heading: NORTH })
  car.advance(0.5)
  car.setSpeed(100 / 3.6)
  const y0 = car.frame.position[1]
  car.inputs.brake = 1
  let abs = false
  for (let t = 0; t < 8 && car.frame.speed > 0.02; t += 0.01) {
    car.update(0.01)
    abs ||= car.frame.events.some((e) => e.kind === 'abs')
  }
  const distance = car.frame.position[1] - y0
  assert.ok(distance > 40 && distance < 46, `${distance.toFixed(1)} m`)
  assert.ok(abs, 'the ABS acted')
  // Without ABS the wheels lock and the stop is longer.
  const locked = new TestDrive(geometry, flatGround(), { heading: NORTH })
  locked.setSpeed(100 / 3.6)
  locked.inputs.brake = 1
  locked.inputs.abs = false
  locked.advance(1)
  assert.ok(locked.frame.wheelSpeed[0] < 1, 'front wheels locked')
  locked.advance(5)
  assert.ok(locked.frame.position[1] - y0 > distance + 3)
})

/** Holds 60 km/h down a 14 % slope on the brakes; returns the seconds until the front discs pass 350 °C, and the hottest. */
function descend(gear: Gear, seconds: number) {
  const car = new TestDrive(geometry, grade(-0.14), { heading: NORTH })
  started(car, gear)
  car.setSpeed(60 / 3.6)
  car.inputs.clutch = gear === 'N' ? 1 : 0
  car.inputs.throttle = 0
  let integral = 0
  let hot = -1
  let hottest = 0
  for (let t = 0; t < seconds; t += 0.02) {
    const err = car.frame.speed - 60 / 3.6
    integral = Math.max(-1, Math.min(1, integral + err * 0.02 * 0.05))
    car.inputs.brake = Math.max(0, Math.min(1, 0.3 + err * 0.15 + integral))
    car.update(0.02)
    const disc = car.frame.brakeTemp[0]
    hottest = Math.max(hottest, disc)
    if (hot < 0 && disc > BRAKE_HEAT.fadeStart) hot = t
    assert.ok(Math.abs(car.frame.speedKmh - 60) < 5 || t < 3, `holding 60 km/h: ${car.frame.speedKmh.toFixed(1)}`)
  }
  return { hot, hottest, car }
}

test('down a 14 % slope at 60 km/h the front discs pass 350 °C on the brakes alone, but not in second gear', () => {
  const coasting = descend('N', 150)
  assert.ok(coasting.hot > 0, `the discs reached ${coasting.hottest.toFixed(0)} °C`)
  // TEST_DRIVE 3.2 says "in about a minute"; the front discs take about 17 kW, so even with no cooling at all they
  // need 90 s from 20 °C. Here: about two minutes, 2 km of descent (see the report).
  assert.ok(coasting.hot > 90 && coasting.hot < 140, `past 350 °C after ${coasting.hot.toFixed(0)} s`)
  assert.ok(fade(coasting.hottest) < 1, 'and the pads fade')
  const second = descend(2, 150)
  assert.ok(second.hottest < 250, `in second the discs stay at ${second.hottest.toFixed(0)} °C`)
  assert.ok(second.car.frame.rpm > 3000, 'the engine is braking at 3400 rpm')
})

test('engine braking: the extended driveline takes about 25 N·m of pumping loss at 3000 rpm with the throttle shut', () => {
  const plain = new Drivetrain()
  assert.equal(plain.differential, false)
  const car = new Drivetrain(undefined, { differential: true })
  const pedals = { throttle: 0, clutch: 1, brake: 0 }
  car.ignition(pedals)
  car.update(3, pedals)
  car.engine = (3000 / 60) * 2 * Math.PI
  car.update(1 / 4000, pedals)
  assert.ok(Math.abs(car.pumpingTorque - 25) < 1, `${car.pumpingTorque.toFixed(1)} N·m`)
  pedals.throttle = 1
  car.update(1 / 4000, pedals)
  assert.equal(car.pumpingTorque, 0)
})

test('the summit climb from cold opens the thermostat, and the fans come on on the steep stretch', () => {
  // 1 km rising from 8 % to 22 %, then on at 22 %; held at 20 km/h in first. (With the 3.46 final drive the clutch
  // slipped all the way up, about 2 kW of extra heat, and the fans came on at the top; with 4.06 (2026-12-16) it
  // grips, and they come on about 500 m along the 22 %.)
  const height = (_x: number, y: number) => (y < 0 ? 0 : y > 1000 ? 150 + 0.22 * (y - 1000) : 0.08 * y + (0.07 * y * y) / 1000)
  const car = new TestDrive(geometry, ground(height), { heading: NORTH, y: -20 })
  started(car, 1)
  car.inputs.brake = 0
  car.inputs.clutch = 0.75
  let opened = -1
  let fans = -1
  let atTop = 0
  for (let t = 0; t < 400 && fans < 0; t += 0.02) {
    car.inputs.throttle = Math.max(0.05, Math.min(1, 0.5 + (20 - car.frame.speedKmh) * 0.15))
    if (car.inputs.clutch > 0) feedClutch(car, 2500, 0.02)
    car.update(0.02)
    const y = car.frame.position[1]
    for (const e of car.frame.events) {
      if (e.kind === 'thermostat') opened = y
      if (e.kind === 'fans') fans = y
    }
    if (y < 1000) atTop = car.frame.coolant
  }
  assert.ok(opened > 0 && opened < 1000, `thermostat opened ${opened.toFixed(0)} m up`)
  assert.ok(fans > 1000 && fans < 1600, `fans on ${fans.toFixed(0)} m up (coolant ${atTop.toFixed(1)} °C at 1 km)`)
  assert.ok(car.frame.fan && car.frame.coolant > FAN_ON - 1)
})

test('time can be slowed and paused, and the frame gives the pose in glTF axes', () => {
  const car = new TestDrive(geometry, flatGround(), { heading: NORTH })
  car.timeScale = 0.1
  car.update(0.1)
  assert.ok(Math.abs(car.time - 0.01) < 1e-9)
  car.paused = true
  car.update(0.1)
  assert.ok(Math.abs(car.time - 0.01) < 1e-9)
  assert.equal(car.frame.paused, true)
  car.paused = false
  car.timeScale = 1
  car.update(1)
  assert.ok(Math.abs(car.time - 0.11) < 1e-9, 'one update runs at most maxStep')
  // Facing north, the car's forward (glTF +Z) is the world's north, which is glTF −Z; its up stays glTF +Y.
  const [x, y, z, w] = car.frame.gltfQuaternion
  const rotate = (v: number[]) => {
    const [vx, vy, vz] = v
    const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx)
    return [vx + w * tx + y * tz - z * ty, vy + w * ty + z * tx - x * tz, vz + w * tz + x * ty - y * tx]
  }
  const forward = rotate([0, 0, 1])
  const up = rotate([0, 1, 0])
  assert.ok(Math.abs(forward[2] + 1) < 0.01 && Math.abs(up[1] - 1) < 0.01, `forward ${forward} up ${up}`)
  const p = car.frame.position
  const g = car.frame.gltfPosition
  assert.deepEqual([...g], [p[0], p[2], -p[1]])
  assert.ok(Math.abs(p[2]) < 0.03, 'the car-frame origin is at the ground')
})

test('a step that runs backwards, or is no number, is no step: the car drives on straight after it', () => {
  for (const wrong of [-159983, -0.02, NaN]) {
    const car = new TestDrive(geometry, flatGround(), { heading: NORTH })
    started(car, 1)
    const time = car.frame.time
    car.update(wrong)
    assert.equal(car.frame.time, time, `${wrong}: time stands still`)
    car.inputs.brake = 0
    car.inputs.clutch = 0.6
    for (let t = 0; t < 4; t += 1 / 60) {
      car.inputs.throttle = 0.6
      feedClutch(car, 2500, 1 / 60)
      car.update(1 / 60)
    }
    assert.ok(car.frame.speedKmh > 5, `${wrong}: ${car.frame.speedKmh.toFixed(1)} km/h after 4 s`)
  }
})

test('ten seconds of driving simulate in well under the 3 ms a frame budget', () => {
  const car = new TestDrive(geometry, flatGround(), { heading: NORTH })
  started(car, 1)
  car.inputs.brake = 0
  car.inputs.clutch = 0.75
  car.inputs.steer = 0.3
  const start = performance.now()
  for (let t = 0; t < 10; t += 1 / 60) {
    car.inputs.throttle = 0.7
    feedClutch(car, 2500, 1 / 60)
    car.update(1 / 60)
  }
  const ms = performance.now() - start
  assert.ok(ms < 900, `10 s took ${ms.toFixed(0)} ms (budget 1800 ms)`)
  assert.ok(car.frame.speedKmh > 10)
})
