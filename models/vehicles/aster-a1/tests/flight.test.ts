/**
 * Flight (task 10 phase 4 step 2): in the air nothing but gravity and drag through the centre of mass acts on the car, so
 * it keeps its spin (angular momentum and turning energy), falls on the path drag gives, and off a crest's lip pitches
 * as a hand calculation says and lands nose first (62 % of its weight on the front).
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { VEHICLE, vehicleGeometry } from '../src/sim/vehicle.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { ASPHALT, flatGround, type Ground } from '@openteardown/drive/world/ground.ts'

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const gltf = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12)))
const nodes: { name: string; extras?: Record<string, unknown> }[] = gltf.nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const NORTH = Math.PI / 2
const G = 9.81
const ground = (height: (x: number, y: number) => number): Ground => ({ height, surface: () => ASPHALT, inSea: () => false, solidsNear: () => [] })

/** The car high over flat ground, moving at `vel` (world) and turning at `omega` (body frame), settled on its wheels first. */
function launched(vel: number[], omega: number[]) {
  const car = new TestDrive(geometry, flatGround())
  car.advance(1)
  const v = car.vehicle
  v.pos[2] += 200
  v.vel.set(vel)
  v.omega.set(omega)
  return car
}

/** Angular momentum, world: R · (I ω), the body's own (the corners turn with it, their weight in its moments). */
function momentum(car: TestDrive) {
  const v = car.vehicle, R = v.R, o = v.omega
  const b = [v.inertia.pitch * o[0], v.inertia.yaw * o[1], v.inertia.roll * o[2]]
  return [0, 1, 2].map((k) => R[3 * k] * b[0] + R[3 * k + 1] * b[1] + R[3 * k + 2] * b[2])
}
const turning = (car: TestDrive) => {
  const v = car.vehicle, o = v.omega
  return 0.5 * (v.inertia.pitch * o[0] ** 2 + v.inertia.yaw * o[1] ** 2 + v.inertia.roll * o[2] ** 2)
}

test('in the air a pitching car keeps its pitch rate, and its nose goes down as ω·t', () => {
  const w = 0.8
  const car = launched([0, 20, 4], [w, 0, 0])
  const p0 = car.frame.pitch
  car.advance(1.5)
  assert.ok(Math.abs(car.vehicle.omega[0] / w - 1) < 0.01, `pitch rate ${car.vehicle.omega[0].toFixed(3)} rad/s, was ${w}`)
  assert.ok(Math.abs(car.vehicle.omega[1]) < 1e-3 && Math.abs(car.vehicle.omega[2]) < 1e-3, 'nothing else turns it')
  // Positive ω about the car's left axis takes the nose down: pitch falls by ω·t (while under 90°).
  const turned = p0 - car.frame.pitch
  assert.ok(Math.abs(turned / (w * 1.5) - 1) < 0.02, `pitched ${turned.toFixed(3)} rad, ω·t ${(w * 1.5).toFixed(3)}`)
})

test('tumbling about all three axes, it keeps its angular momentum and turning energy', () => {
  const car = launched([3, 15, 6], [1.2, -0.7, 2.5])
  const L0 = momentum(car), E0 = turning(car)
  for (let k = 0; k < 6; k++) {
    car.advance(0.25)
    const L = momentum(car), E = turning(car)
    const dL = Math.hypot(L[0] - L0[0], L[1] - L0[1], L[2] - L0[2]) / Math.hypot(...L0)
    assert.ok(dL < 0.02, `angular momentum moved ${(dL * 100).toFixed(2)} % by ${((k + 1) * 0.25).toFixed(2)} s`)
    assert.ok(Math.abs(E / E0 - 1) < 0.01, `turning energy ${E.toFixed(0)} J, was ${E0.toFixed(0)} J`)
  }
})

test('it falls on the path gravity and drag give, nothing more', () => {
  const car = launched([0, 25, 5], [0, 0, 0])
  const v = car.vehicle
  // Hand: the centre of mass under gravity and ½ρ·CdA·|v|·v over the whole car's mass, stepped finely.
  const p = [v.pos[0], v.pos[1], v.pos[2]], u = [0, 25, 5]
  const k = (0.5 * VEHICLE.air.density * VEHICLE.air.cda) / v.mass
  const dt = 1e-4
  for (let t = 0; t < 2 - 1e-9; t += dt) {
    const s = Math.hypot(u[0], u[1], u[2])
    u[0] -= dt * k * s * u[0]; u[1] -= dt * k * s * u[1]; u[2] -= dt * (G + k * s * u[2])
    p[0] += dt * u[0]; p[1] += dt * u[1]; p[2] += dt * u[2]
  }
  car.advance(2)
  const off = Math.hypot(v.pos[0] - p[0], v.pos[1] - p[1], v.pos[2] - p[2])
  assert.ok(off < 0.05, `${off.toFixed(3)} m from the hand path (${v.pos[1].toFixed(2)}, ${v.pos[2].toFixed(2)} against ${p[1].toFixed(2)}, ${p[2].toFixed(2)})`)
})

/**
 * A ramp north from y = 0 rising to 1.6 m at 20 % (eased in over 2 m), its lip at y = 9, flat ground 1.6 m below it
 * past that (a drop, as off a bank onto a road).
 */
const LIP = 9, RISE = 0.2, EASE = 2
const rampHeight = (y: number) => y <= 0 ? 0 : y < EASE ? (RISE * y * y) / (2 * EASE) : y < LIP ? RISE * (y - EASE / 2) : 0
const ramp = ground((_x, y) => rampHeight(y))

for (const speed of [12, 20]) {
  test(`off a crest's lip at ${speed} m/s it pitches as the hand calculation says and lands nose first`, () => {
    const car = new TestDrive(geometry, ramp, { y: -25, heading: NORTH })
    car.advance(0.5)
    car.setSpeed(speed + 1)
    const v = car.vehicle
    const h = 0.002
    let t = 0, frontOff = NaN, takeOff = NaN, pitch0 = 0, rate0 = 0, landed = NaN, firstTouch = ''
    const pitchAt: [number, number][] = []
    while (t < 6) {
      car.advance(h)
      t += h
      const l = car.frame.load
      const air = l[0] === 0 && l[1] === 0 && l[2] === 0 && l[3] === 0
      if (Number.isNaN(frontOff) && l[0] === 0 && l[1] === 0 && v.pos[1] > LIP - 3) frontOff = t
      if (Number.isNaN(takeOff) && air && v.pos[1] > LIP - 3) { takeOff = t; pitch0 = car.frame.pitch; rate0 = v.omega[0] }
      if (!Number.isNaN(takeOff) && Number.isNaN(landed)) {
        if (!air || car.frame.underbody.some((f) => f > 0)) {
          landed = t
          firstTouch = l[0] + l[1] > 0 ? 'front' : l[2] + l[3] > 0 ? 'rear' : 'body'
          break
        }
        pitchAt.push([t - takeOff, car.frame.pitch])
      }
    }
    assert.ok(!Number.isNaN(takeOff) && !Number.isNaN(landed), `took off ${takeOff} s, landed ${landed} s`)
    // Hand calculation 1, the take-off: from the front wheels leaving the lip until the rear do, the car pivots on its rear
    // tyres with nothing under its front: α = m·g·a / (I + m·a²), a the centre's distance ahead of the rear axle along the
    // ramp, for the time the rear takes to reach the lip.
    const L = 2.55, a = VEHICLE.frontShare * L, M = v.mass, I = v.inertia.pitch
    const alpha = (M * G * a * Math.cos(Math.atan(RISE))) / (I + M * a * a)
    const hand = alpha * (takeOff - frontOff)
    assert.ok(rate0 > 0, `nose going down at take-off: ${rate0.toFixed(3)} rad/s`)
    assert.ok(Math.abs(rate0 / hand - 1) < 0.35, `take-off pitch rate ${rate0.toFixed(3)} rad/s, the pivot ${hand.toFixed(3)} rad/s over ${(takeOff - frontOff).toFixed(3)} s`)
    // Hand calculation 2, in the air: no torque, so the pitch goes as θ0 − ω0·t: within 10 % of the turn, all the way down.
    for (const [dt, p] of pitchAt) {
      const want = rate0 * dt, got = pitch0 - p
      if (want > 0.02) assert.ok(Math.abs(got / want - 1) < 0.1, `${dt.toFixed(2)} s in the air: pitched ${got.toFixed(3)} rad, ω0·t ${want.toFixed(3)}`)
    }
    assert.equal(firstTouch, 'front', 'it lands on its front wheels first')
    console.log(`# ${speed} m/s: ${(landed - takeOff).toFixed(2)} s in the air, take-off ${rate0.toFixed(2)} rad/s (pivot ${hand.toFixed(2)}), lands ${((pitch0 - car.frame.pitch) * 180 / Math.PI).toFixed(0)}° nose down from take-off`)
  })
}
