import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Object3D } from 'three'
import { hidesInside, InsideParts } from '../src/scene/testDriveCameras.ts'

const part = (name: string, parent: Object3D) => {
  const o = new Object3D()
  o.name = name
  parent.add(o)
  return o
}

test("driver's seat: leaves out what a driver cannot see, and only that", () => {
  assert.equal(hidesInside('chase', false), 'all')
  assert.equal(hidesInside('driver', false), 'driver')
  assert.equal(hidesInside('bonnet', false), 'none')
  assert.equal(hidesInside('driver', true), 'none')

  const root = new Object3D()
  const bay = part('EngineBay_Assembly', root)
  const engine = part('Engine_Assembly', bay)
  const hood = part('Hood', bay)
  const pedals = part('Brake_PedalBox', root)
  const wheel = part('FL_SteerPivot', root)
  const lamps = part('Headlights', root)
  const seat = part('Int_FrontSeats', root)
  const inside = new InsideParts(root)

  inside.set('driver')
  assert.deepEqual([engine, hood, pedals, wheel, lamps, seat].map((o) => o.visible), [false, true, true, false, false, true])
  // The outside cameras: the bay and the pedals go, the wheels and lamps come back.
  inside.set('all')
  assert.deepEqual([engine, hood, pedals, wheel, lamps, seat].map((o) => o.visible), [false, true, false, true, true, true])
  // A part already hidden for its own reason stays hidden after.
  inside.set('none')
  wheel.visible = false
  inside.set('driver')
  inside.set('none')
  assert.deepEqual([engine, hood, pedals, wheel, lamps, seat].map((o) => o.visible), [true, true, true, false, true, true])
  // Only the outside cameras' parts count as inside, for the cheap copy and the shadows.
  assert.equal(inside.has(wheel), false)
  assert.equal(inside.has(pedals), true)
})
