import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { LOOSE_GROUND, looseRolling, patchyGrip } from '@openteardown/drive/sim/looseGround.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { newTyreForce, tyreForces, TYRE, type Patch } from '../src/sim/tyre.ts'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { ASPHALT, flatGround, type SurfaceGrip } from '@openteardown/drive/world/ground.ts'

// World revamp 6.5: loose ground behaves loose. A tyre sinks in (more with load and slip), a sliding one ploughs up a bank
// that keeps some of its grip, and the grip differs a little from place to place.

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const GRAVEL: SurfaceGrip = { id: 5, name: 'gravel', peak: 0.6, slide: 0.5, rolling: 0.03 }
const MUD: SurfaceGrip = { id: 7, name: 'mud', peak: 0.35, slide: 0.3, rolling: 0.08 }

test('loose ground: a tyre sinks in further under load and when it slips, and the table still holds for a wheel at its usual load', () => {
  for (const s of [GRAVEL, MUD]) {
    assert.ok(Math.abs(looseRolling(s.rolling, TYRE.nominalLoad, 0) - s.rolling) < 1e-12, 'TEST_DRIVE 3.3')
    const heavy = looseRolling(s.rolling, 2 * TYRE.nominalLoad, 0), spun = looseRolling(s.rolling, TYRE.nominalLoad, 1)
    assert.ok(heavy > 1.12 * s.rolling && heavy < 1.3 * s.rolling, `${s.name}: ${heavy.toFixed(4)}`)
    assert.ok(spun > 1.8 * s.rolling && spun < 2.6 * s.rolling, `${s.name}: ${spun.toFixed(4)}`)
  }
})

test('loose ground: a locked wheel keeps over 90 % of its grip on gravel, under 82 % on asphalt, and never has more than at the peak', (t) => {
  const force = (surface: SurfaceGrip, omega: number, vx = 10, vy = 0) => {
    const out = newTyreForce(), patch: Patch = { x: 0, y: 0 }
    tyreForces(out, TYRE.nominalLoad, vx, vy, omega, surface, patch, 0)
    return Math.hypot(out.fx, out.fy)
  }
  const kept: Record<string, number> = {}
  for (const s of [ASPHALT, GRAVEL, MUD]) {
    let most = 0
    for (let k = 0; k <= 1; k += 0.005) most = Math.max(most, force(s, (10 * (1 - k)) / TYRE.radius))
    kept[s.name] = force(s, 0) / most
    assert.ok(most <= s.peak * TYRE.nominalLoad * 1.0001)
  }
  t.diagnostic(`a locked wheel keeps ${Object.entries(kept).map(([k, v]) => `${(100 * v).toFixed(0)} % on ${k}`).join(', ')}`)
  assert.ok(kept.asphalt > 0.74 && kept.asphalt < 0.82)
  assert.ok(kept.gravel > 0.9 && kept.mud > 0.9)
  // Sideways too: sliding broadside, the tyre's side pushes the bank.
  assert.ok(force(GRAVEL, 2 / TYRE.radius, 2, 10) > 0.9 * 0.6 * TYRE.nominalLoad)
})

test('loose ground: the grip differs by up to 8 % from place to place, smoothly, the same every time, and asphalt not at all', () => {
  let lo = 2, hi = 0, sum = 0, n = 0
  for (let x = -300; x < 300; x += 1.37) {
    for (let y = -40; y < 40; y += 1.21) {
      const g = patchyGrip(x, y)
      assert.equal(g, patchyGrip(x, y))
      assert.ok(Math.abs(patchyGrip(x + 0.02, y) - g) < 0.005 && Math.abs(patchyGrip(x, y + 0.02) - g) < 0.005, 'smooth')
      lo = Math.min(lo, g)
      hi = Math.max(hi, g)
      sum += g
      n++
    }
  }
  assert.ok(lo >= 1 - LOOSE_GROUND.patchy && hi <= 1 + LOOSE_GROUND.patchy && hi - lo > 0.14, `${lo.toFixed(3)} to ${hi.toFixed(3)}`)
  assert.ok(Math.abs(sum / n - 1) < 0.003, 'no more and no less on the whole')
  for (const surface of [ASPHALT, GRAVEL]) {
    const car = new TestDrive(geometry, flatGround(0, surface), { heading: 0 })
    car.setSpeed(8)
    const seen = new Set<number>()
    for (let i = 0; i < 1000; i++) { car.advance(0.001); seen.add(car.vehicle.grip[0]) }
    if (surface === ASPHALT) assert.deepEqual([...seen], [1])
    else assert.ok(seen.size > 500)
  }
})

test('loose ground: on gravel locked wheels stop the car about as soon as ABS, on asphalt they do not', (t) => {
  const stop = (surface: SurfaceGrip, abs: boolean) => {
    const car = new TestDrive(geometry, flatGround(0, surface), { heading: 0 })
    car.setSpeed(60 / 3.6)
    const x0 = car.vehicle.pos[0]
    car.inputs.clutch = 1
    car.inputs.brake = 1
    car.inputs.abs = abs
    for (let ms = 0; ms < 12_000 && car.vehicle.forwardSpeed > 0.05; ms++) car.advance(0.001)
    return Math.hypot(car.vehicle.pos[0] - x0, car.vehicle.pos[1])
  }
  const road = [stop(ASPHALT, true), stop(ASPHALT, false)], loose = [stop(GRAVEL, true), stop(GRAVEL, false)]
  t.diagnostic(`60-0 km/h: asphalt ${road[0].toFixed(1)} m with ABS, ${road[1].toFixed(1)} m locked; gravel ${loose[0].toFixed(1)} m with ABS, ${loose[1].toFixed(1)} m locked`)
  assert.ok(road[1] > 1.12 * road[0])
  assert.ok(loose[1] < 1.03 * loose[0])
})
