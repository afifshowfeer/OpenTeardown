import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { ASPHALT, type Ground } from '@openteardown/drive/world/ground.ts'
import { attachGeometry, setGroundLoader, tick, useTestDrive, whenReady } from '../src/sim/testDriveStore.ts'

// A car put down somewhere stands on its parking brake until the driver drives off (2026-12-16: at the forest
// trail it rolled off at 9 km/h before a hand was on the controls).

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)

/** A 12 % slope rising north, the way the car faces at the yard: left alone it rolls back. */
const slope: Ground = { height: (_x, y) => 10 + 0.12 * (y + 60), surface: () => ASPHALT, inSea: () => false, solidsNear: () => [] }

test('parking brake: a car put down on a slope stays until the driver drives off', async () => {
  setGroundLoader(async () => slope)
  attachGeometry(geometry)
  const store = () => useTestDrive.getState()
  store().open()
  const sim = (await whenReady())!
  const run = (s: number) => { for (let i = 0; i < s * 60; i++) tick(1 / 60) }

  run(3)
  assert.ok(Math.abs(sim.frame.speedKmh) < 0.5, `held at the yard: ${sim.frame.speedKmh} km/h`)
  assert.equal(store().readout?.pedals.handbrake, 1, 'the readout shows the brake on')

  // Starting the engine and putting a gear in with the clutch down does not let it go.
  store().ignition()
  run(2)
  store().setPointer('clutch', 1)
  run(0.3)
  store().selectGear(1)
  run(1)
  assert.ok(Math.abs(sim.frame.speedKmh) < 0.5, 'still held with the clutch down')

  // Letting the clutch up to the bite does, and the car pulls away up the hill with the accelerator.
  // (Half throttle cannot: its torque, less the engine's friction, peaks below what 12 % needs in first.)
  store().setPointer('throttle', 0.8)
  store().letGoClutch()
  run(4)
  assert.ok(sim.frame.speedKmh > 3, `drove off: ${sim.frame.speedKmh} km/h`)
  assert.equal(store().readout?.pedals.handbrake, 0)

  // A new place holds it again; working the handbrake by hand hands it back to the driver, and it rolls.
  store().setPointer('throttle', 0)
  store().setPointer('clutch', 1)
  run(0.2)
  store().selectGear('N')
  store().jumpTo('yard')
  run(2)
  assert.ok(Math.abs(sim.frame.speedKmh) < 0.5, 'held after the jump')
  store().setPointer('handbrake', 1)
  run(0.2)
  store().setPointer('handbrake', 0)
  run(3)
  assert.ok(sim.frame.speedKmh < -2, `rolls back once the driver let go of the handbrake: ${sim.frame.speedKmh} km/h`)
})
