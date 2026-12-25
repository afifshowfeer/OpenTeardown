import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { TestDrive } from '../src/sim/testDrive.ts'
import { newTyreForce, tyreForces, TYRE, type Patch, type Slip } from '../src/sim/tyre.ts'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { ASPHALT, flatGround, type SurfaceGrip } from '@openteardown/drive/world/ground.ts'

// World revamp 6.2: a tyre's grip builds up over the distance it rolls (the relaxation length), not at once.

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const GRAVEL: SurfaceGrip = { id: 4, name: 'gravel', peak: 0.6, slide: 0.5, rolling: 0.03 }
const load = TYRE.nominalLoad
const DT = 1 / 4000

test('relaxation length: after a step of slip the force reaches 63 % in that distance, longer on loose ground', () => {
  for (const [surface, want] of [[ASPHALT, TYRE.relaxation.road], [GRAVEL, TYRE.relaxation.loose]] as const) {
    for (const speed of [8, 25]) {
      for (const way of ['across', 'along'] as const) {
        // A small step, where the force is in proportion to the slip: 0.5° of slip angle, or 0.5 % of wheel speed.
        const vy = way === 'across' ? speed * Math.tan((0.5 * Math.PI) / 180) : 0
        const omega = (speed * (way === 'along' ? 1.005 : 1)) / TYRE.radius
        const patch: Patch = { x: 0, y: 0 }
        const slip: Slip = { kappa: 0, tan: 0 }
        const out = newTyreForce()
        tyreForces(out, load, speed, vy, omega, surface, patch, 0)
        const settled = Math.hypot(out.fx, out.fy)
        let rolled = 0
        do {
          tyreForces(out, load, speed, vy, omega, surface, patch, DT, slip)
          rolled += speed * DT
        } while (Math.hypot(out.fx, out.fy) < settled * (1 - 1 / Math.E))
        assert.ok(Math.abs(rolled / want[way] - 1) < 0.06, `${surface.name}, ${way}, ${speed} m/s: ${rolled.toFixed(3)} m, want ${want[way]} m`)
      }
    }
  }
})

test('relaxation length: at walking pace a disturbed wheel settles at once, and the hand-over to standing still is smooth', (t) => {
  for (const speed of [0.7, 1, 2, 3, 4, 6]) {
    const car = new TestDrive(geometry, flatGround(), { heading: 0 })
    car.advance(0.3)
    car.setSpeed(speed)
    car.advance(0.3)
    // A rear wheel knocked 20 % fast: count how often its force turns round before it is quiet again.
    const v = car.vehicle
    v.wheelSpeed[2] *= 1.2
    let swings = 0, way = 0, last = v.fx[2], quiet = 0
    for (let ms = 0; ms < 300; ms++) {
      car.advance(0.001)
      const d = v.fx[2] - last
      last = v.fx[2]
      if (Math.abs(d) > 5) {
        if (way !== 0 && Math.sign(d) !== way) swings++
        way = Math.sign(d)
        quiet = ms
      }
    }
    t.diagnostic(`${speed} m/s: quiet after ${quiet} ms, ${swings} swings`)
    assert.ok(quiet < 150 && swings <= 6, `${speed} m/s: ${swings} swings in ${quiet} ms`)
  }
  // Slowing from 1 m/s to rest with a steady drag on the tyre, its force never steps.
  const patch: Patch = { x: 0, y: 0 }, slip: Slip = { kappa: 0, tan: 0 }
  const out = newTyreForce()
  let before = NaN, step = 0
  for (let speed = 1; speed > 0; speed -= 3 * DT) {
    tyreForces(out, load, speed, 0, (speed * 0.98) / TYRE.radius, ASPHALT, patch, DT, slip)
    if (Number.isFinite(before)) step = Math.max(step, Math.abs(out.fx - before))
    before = out.fx
  }
  assert.ok(step < 0.01 * load, `${step.toFixed(1)} N in a step`)
})

test('relaxation length: 100 to 0 with ABS is still 40 to 46 m', (t) => {
  const car = new TestDrive(geometry, flatGround(), { heading: 0 })
  car.advance(0.3)
  car.setSpeed(100 / 3.6)
  const x0 = car.frame.position[0]
  car.inputs.brake = 1
  while (car.frame.speed > 0.02 && car.time < 20) car.advance(0.005)
  const stop = car.frame.position[0] - x0
  t.diagnostic(`100-0: ${stop.toFixed(1)} m`)
  assert.ok(stop > 40 && stop < 46, `${stop.toFixed(1)} m`)
})
