import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { ACROSS, ANGLES, COS, flatDeflection, flatEnergy, LINES, press, Pressed, SIN } from '../src/sim/contactPatch.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { TYRE } from '../src/sim/tyre.ts'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { ASPHALT, flatGround, type Ground } from '@openteardown/drive/world/ground.ts'

// World revamp 6.1: all the ground a tyre touches shares its load, in place of the deepest sample taking it all.

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const NORTH = Math.PI / 2
const r = TYRE.radius

const p = new Float64Array(ANGLES * LINES), q = new Float64Array(ANGLES * LINES)
/** Presses a wheel pitched by `pitch` on ground at height(x) under a centre at height z; all three lines, or only some. */
function wheel(height: (x: number, line: number) => number, z: number, pitch = 0) {
  const c = Math.cos(pitch), s = Math.sin(pitch)
  for (let k = 0; k < LINES; k++) {
    for (let j = 0; j < ANGLES; j++) {
      // The ground point straight above or below the rim, in the wheel's plane.
      const x = r * (SIN[j] * c + COS[j] * s)
      const down = z - height(x, k)
      p[k * ANGLES + j] = x * c - down * s
      q[k * ANGLES + j] = x * s + down * c
    }
  }
  return press(p, q)
}
const load = () => TYRE.stiffness * Pressed.deflection * Pressed.share

test('contact patch: flat ground gives exactly 200 kN/m, square to the ground, however deep and however pitched', () => {
  for (const d of [0.0001, 0.001, 0.005, 0.0175, 0.03, 0.05]) {
    for (const pitch of [0, 0.003, 0.02, -0.05]) {
      assert.ok(wheel(() => 0, r - d, pitch))
      assert.ok(Math.abs(load() - TYRE.stiffness * d) < 0.2, `${d * 1000} mm, pitch ${pitch}: ${load().toFixed(2)} N`)
      // The push is straight up in the world: turned back by the pitch, nothing points along the ground.
      const along = Pressed.forward * Math.cos(pitch) - Pressed.up * Math.sin(pitch)
      // (At 5 cm the patch reaches the ends of the sampled stretch: there it is near enough.)
      assert.ok(Math.abs(along) < (d < 0.05 ? 1e-9 : 1e-4), `no push along flat ground (${along})`)
      assert.ok(Math.abs(Pressed.across) < 1e-9)
    }
  }
  assert.equal(wheel(() => 0, r + 0.001), false, 'in the air')
  assert.ok(Math.abs(flatDeflection(flatEnergy(0.02)) - 0.02) < 1e-8)
})

test('contact patch: the tyre wraps round a narrow hump and is softer there; on one edge it leans', () => {
  const d = 0.02
  const hump = (x: number) => -(x * x) / (2 * 0.25) // a rock's top, 25 cm radius
  wheel(hump, r - d)
  assert.ok(load() < 0.9 * TYRE.stiffness * d && load() > 0.5 * TYRE.stiffness * d, `${load().toFixed(0)} N of ${TYRE.stiffness * d} N`)
  wheel((_x, k) => (k === 2 ? 0 : -0.1), r - d)
  assert.equal(Pressed.across, ACROSS[2], 'the load sits on the edge that touches')
  assert.ok(load() < 0.65 * TYRE.stiffness * d, 'a third of the tread carries less')
  // A step ahead pushes back, but never further back than the ray to it.
  wheel((x) => (x > 0.1 ? 0.12 : 0), r - 0.0175)
  assert.ok(Pressed.forward < -0.1 && Pressed.forward > -Math.sin((36 * Math.PI) / 180), `back by ${Pressed.forward.toFixed(2)}`)
})

/** A rock 15 cm high and 80 cm across under the left wheels' track, as the rock garden's are shaped. */
const rock: Ground = {
  ...flatGround(),
  height: (x, y) => { const d = Math.hypot(x + 0.765, y - 3) / 0.4; return d >= 1 ? 0 : 0.15 * Math.pow(1 - d * d, 0.6) },
}

test('contact patch: rolling over a 15 cm rock at 3 km/h the force changes smoothly', (t) => {
  const car = new TestDrive(geometry, rock, { heading: NORTH })
  car.advance(0.5)
  const v = car.vehicle
  let jump = 0, peak = 0, last = v.load[0]
  while (car.frame.position[1] < 2.8) {
    v.vel[1] = 3 / 3.6
    car.advance(0.001)
    jump = Math.max(jump, Math.abs(v.load[0] - last))
    peak = Math.max(peak, v.load[0])
    last = v.load[0]
  }
  t.diagnostic(`left front load: up to ${peak.toFixed(0)} N, largest change in a millisecond (0.8 mm of rolling) ${jump.toFixed(0)} N`)
  assert.ok(peak > 5000, 'it climbed the rock')
  assert.ok(jump < 200, `${jump.toFixed(0)} N in a millisecond (1288 N when the deepest sample took it all)`)
})

test('contact patch: standing, the loads and the creep are as they were', (t) => {
  const car = new TestDrive(geometry, flatGround(), { heading: NORTH })
  car.advance(3)
  const [fl, , rl] = car.frame.load
  assert.ok(Math.abs(fl / car.vehicle.staticLoad[0] - 1) < 0.005 && Math.abs(rl / car.vehicle.staticLoad[2] - 1) < 0.005)
  // In neutral, brakes off, on the flat and on the yard's 0.5 %: it stands.
  for (const g of [0, 0.005]) {
    const c = new TestDrive(geometry, { ...flatGround(0, ASPHALT), height: (_x, y) => g * y }, { heading: NORTH })
    c.advance(2)
    const y0 = c.frame.position[1]
    c.advance(10)
    const creep = Math.abs(c.frame.position[1] - y0) / 10
    t.diagnostic(`${g * 100} % slope: creeps ${(creep * 1000).toFixed(3)} mm/s`)
    assert.ok(creep < 1e-4, `${(creep * 1000).toFixed(2)} mm/s`)
  }
})
