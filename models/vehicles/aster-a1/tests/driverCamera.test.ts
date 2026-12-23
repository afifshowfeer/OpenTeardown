import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Object3D, Vector3 } from 'three'
import { DRIVER_LOOK, driverEyes, driverLook, hidesInside, InsideParts } from '../src/scene/testDriveCameras.ts'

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

test("driver's seat: a drag turns the driver's head, as far as a seated driver turns it", () => {
  const eye = new Vector3()
  const target = new Vector3()
  const look = (yaw: number, pitch: number) => {
    driverEyes(yaw, pitch, eye, target)
    return target.clone().sub(eye).normalize()
  }
  // Straight ahead: the seat's own look, 5° down, from the seat's eyes.
  const ahead = look(0, 0)
  assert.ok(Math.abs(eye.x + 0.36) < 1e-9 && Math.abs(eye.y - 1.16) < 1e-9 && Math.abs(eye.z + 0.38) < 1e-9)
  assert.ok(ahead.z > 0.99 && ahead.y < 0 && Math.abs(ahead.x) < 1e-9)
  // Yaw positive turns to the car's left (+X), negative to the right; the horizon stays level.
  assert.ok(look(Math.PI / 2, 0).x > 0.99)
  assert.ok(look(-Math.PI / 2, 0).x < -0.99)
  // Up and down.
  assert.ok(look(0, 0.4).y > 0.25)
  assert.ok(look(0, -0.6).y < -0.6)
  // The head turns on the neck: the eyes move a few centimetres, never out of the seat.
  driverEyes(DRIVER_LOOK.yaw, 0, eye, target)
  assert.ok(eye.distanceTo(new Vector3(-0.36, 1.16, -0.38)) < 0.2)

  // Held within reach, however far the mouse goes.
  assert.deepEqual(driverLook({ yaw: 0, pitch: 0 }, 10, 10), { yaw: DRIVER_LOOK.yaw, pitch: DRIVER_LOOK.up })
  assert.deepEqual(driverLook({ yaw: 0, pitch: 0 }, -10, -10), { yaw: -DRIVER_LOOK.yaw, pitch: -DRIVER_LOOK.down })
  assert.deepEqual(driverLook({ yaw: 0.5, pitch: -0.1 }, 0.25, 0.1), { yaw: 0.75, pitch: 0 })
})

test('the cabin is shut: dust and plants are cut inside it, and only there', async () => {
  const { inCabin, CABIN_GLSL } = await import('../src/scene/cabinCut.ts')
  // Inside: the driver's eyes, the seats, the rear bench, the boot, just under the headlining.
  for (const p of [[-0.36, 1.16, -0.38], [0.36, 0.7, -0.2], [0, 0.6, -1.0], [0, 0.8, -1.7], [0.3, 1.45, -0.5]]) assert.ok(inCabin(p[0], p[1], p[2]), `${p}`)
  // Outside: over the roof, under the floor, beside the doors, over the bonnet ahead of the windscreen, in the bay,
  // behind the tailgate glass, and well away.
  for (const p of [[0, 1.6, -0.5], [0, 0.15, -0.5], [0.9, 1.0, -0.5], [0, 1.3, 0.6], [0, 0.8, 1.5], [0, 1.4, -1.75], [5, 1, 0]]) assert.ok(!inCabin(p[0], p[1], p[2]), `${p}`)
  // The shader's test is the same arithmetic.
  assert.match(CABIN_GLSL, /0\.80 - 0\.33/)
  assert.match(CABIN_GLSL, /0\.91 - 1\.59/)
})
