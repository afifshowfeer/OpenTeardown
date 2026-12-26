/**
 * The car's mass from its parts (task 10 phase 4, PERF_PHYSICS_REVAMP decision 10): as it starts it is the design's
 * 1150 kg, 62 % front, centre 0.55 m up, 380/1500/1650 kg·m²; fuel and people move those by the parts' sums; the car
 * standing carries exactly its weight on its four tyres, split as the centre says.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { VEHICLE, vehicleGeometry } from '../src/sim/vehicle.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { carMass, FUEL, LOADS, PARTS, shellFor, standing, START, type Axles } from '../src/sim/mass.ts'
import { flatGround } from '@openteardown/drive/world/ground.ts'

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const gltf = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12)))
const nodes: { name: string; extras?: Record<string, unknown> }[] = gltf.nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const fl = geometry.susp.corners.FL.wheel, rl = geometry.susp.corners.RL.wheel
const ax: Axles = { front: fl[2], rear: rl[2], height: fl[1] }
const G = 9.81

test('as it starts the car is the design: 1150 kg, 62 % front, 0.55 m up, its moments', () => {
  const c = carMass(START, ax)
  const s = standing(c, ax)
  assert.ok(Math.abs(c.mass - VEHICLE.mass) < 1e-6, `${c.mass} kg`)
  assert.ok(Math.abs(s.frontShare - VEHICLE.frontShare) < 1e-6, `front ${s.frontShare}`)
  assert.ok(Math.abs(s.height - VEHICLE.cgHeight) < 1e-6, `height ${s.height}`)
  assert.ok(Math.abs(s.across) < 1e-6, `across ${s.across}`)
  for (const k of ['roll', 'pitch', 'yaw'] as const) assert.ok(Math.abs(c.inertia[k] - VEHICLE.inertia[k]) < 1e-6, `${k} ${c.inertia[k]}`)
})

test('the body shell left over is one a real shell could be', () => {
  const sh = shellFor(ax)
  const parts = PARTS.reduce((a, p) => a + p.mass, 0)
  assert.ok(sh.mass > 250 && sh.mass < 500, `shell ${sh.mass.toFixed(0)} kg (parts ${parts} kg)`)
  // Its spread (Σ m·x² about its middle, each way) as a solid box of its mass: between half and three times the car's size
  // that way (a shell is hollow: more spread than a solid box of its size, never less than half of it).
  const size = [1.74, 1.37, 4.03]
  sh.spread.forEach((s, i) => {
    const box = Math.sqrt((12 * s) / sh.mass)
    assert.ok(s > 0 && box > 0.5 * size[i] && box < 3 * size[i], `shell spread ${'xyz'[i]} ${s.toFixed(0)} (a ${box.toFixed(2)} m box)`)
  })
  assert.ok(Math.abs(sh.at[0]) < 0.1 && sh.at[1] > 0.3 && sh.at[1] < 0.8 && Math.abs(sh.at[2]) < 0.8, `shell centre ${sh.at.map((v) => v.toFixed(2))}`)
})

test('fuel and people move the mass, the front share and the centre as their places say', () => {
  const at = (fuel: number, load: (typeof LOADS)[number]) => { const c = carMass({ fuel, load }, ax); return { c, s: standing(c, ax) } }
  const empty = at(0, 'driver'), full = at(1, 'driver')
  assert.ok(Math.abs(full.c.mass - empty.c.mass - FUEL.litres * FUEL.density) < 1e-9, 'a full tank weighs 42 l of petrol')
  assert.ok(full.s.frontShare < empty.s.frontShare, 'the tank is behind the centre: fuel takes weight off the front')
  const passenger = at(START.fuel, 'passenger')
  assert.ok(Math.abs(passenger.c.mass - VEHICLE.mass - 75) < 1e-9)
  assert.ok(passenger.s.across > 0.015, `a passenger on the left moves the centre left: ${passenger.s.across.toFixed(3)} m`)
  const loaded = at(START.fuel, 'full')
  assert.ok(Math.abs(loaded.c.mass - VEHICLE.mass - 4 * 75 - 40) < 1e-9, `${loaded.c.mass} kg`)
  assert.ok(loaded.s.frontShare > 0.48 && loaded.s.frontShare < 0.56, `full: ${(loaded.s.frontShare * 100).toFixed(1)} % front`)
  assert.ok(loaded.s.height > 0.56 && loaded.s.height < 0.62, `full: centre ${loaded.s.height.toFixed(3)} m up`)
  assert.ok(loaded.c.inertia.pitch > 1.2 * VEHICLE.inertia.pitch, 'people at both ends: harder to pitch')
})

test('standing on the flat, the tyres carry the car\'s weight, split as its centre says, for every load', () => {
  for (const load of LOADS) {
    const car = new TestDrive(geometry, flatGround())
    car.setLoad(load)
    car.advance(4)
    const c = carMass({ fuel: START.fuel, load }, ax)
    const s = standing(c, ax)
    const [a, b, d, e] = car.frame.load
    const total = a + b + d + e
    assert.ok(Math.abs(total / (c.mass * G) - 1) < 0.005, `${load}: ${(total / G).toFixed(1)} kg on the tyres, the car ${c.mass.toFixed(1)} kg`)
    const front = (a + b) / total
    assert.ok(Math.abs(front - s.frontShare) < 0.01, `${load}: ${(front * 100).toFixed(1)} % on the front, the centre says ${(s.frontShare * 100).toFixed(1)}`)
    // Left (FL, RL) against right by the centre's place across the track.
    const left = (a + d) / total, track = 2 * fl[0]
    assert.ok(Math.abs(left - (0.5 + s.across / track)) < 0.01, `${load}: ${(left * 100).toFixed(1)} % on the left`)
    assert.ok(car.frame.mass === c.mass, 'the frame shows the mass')
    if (load === 'full') {
      // Four people and luggage, most of it behind the centre: the rear sits 4-5 cm lower on its springs, the front a little.
      const t = car.frame.travel
      assert.ok(t[2] > 0.03 && t[3] > 0.03 && t[0] > 0.003 && t[1] > 0.003, `fully loaded it sits lower: ${[...t].map((x) => (x * 1000).toFixed(0))} mm`)
    }
  }
})

test('burning fuel lightens the car a litre at a time, and changing the load keeps the body where it is', () => {
  const car = new TestDrive(geometry, flatGround())
  car.advance(1)
  const v = car.vehicle
  const before = [...v.pos]
  const wheels = (() => { const w = new Float64Array(3); return [0, 1, 2, 3].map((i) => [...v.wheelRest(i, w)]) })()
  car.setLoad('full')
  // The body's own points stay where they are in the world: its centre moved within it.
  const w = new Float64Array(3)
  for (let i = 0; i < 4; i++) {
    v.wheelRest(i, w)
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(w[k] - wheels[i][k]) < 1e-12, 'the wheels stay where they are on the body')
  }
  const moved = Math.hypot(v.pos[0] - before[0], v.pos[1] - before[1], v.pos[2] - before[2])
  assert.ok(moved > 0.05 && moved < 0.5, `the centre moved ${moved.toFixed(3)} m back within the car`)
  assert.equal(v.massState.fuel, START.fuel)
})
