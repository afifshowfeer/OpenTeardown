import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  combineInputs, newKeys, newPad, newPointer, newTrackside, steerLimit, TRACKSIDE, tracksideStep,
  worldToScene,
} from '../src/sim/testDriveLogic.ts'
import { newMix, soundMix, type SoundFrame } from '../src/sim/sound.ts'
import { defaultPadMap, readBindings, STANDARD } from '../src/sim/padBindings.ts'

const near = (a: number, b: number, tol = 1e-9) => Math.abs(a - b) <= tol

test('gamepad: dead zone and curve on the stick, triggers as pedals, a press reported once', () => {
  const was: Record<string, boolean> = {}
  const map = defaultPadMap()
  const buttons = new Array(16).fill(0)
  let r = readBindings(map, [0.05, 0, 0, 0], buttons, was)
  assert.equal(r.controls.steer, null, 'inside the dead zone the stick leaves the steering to the keys')
  assert.equal(r.controls.throttle, 0)
  // Full right is full right lock (negative, as the right key); half way is well under half (the curve).
  r = readBindings(map, [1, 0, 0, 0], buttons, was)
  assert.ok(near(r.controls.steer!, -1))
  r = readBindings(map, [-0.5, 0, 0, 0], buttons, was)
  assert.ok(r.controls.steer! > 0.2 && r.controls.steer! < 0.4, `half left ${r.controls.steer}`)
  buttons[STANDARD.rt] = 1
  buttons[STANDARD.lt] = 0.02
  buttons[STANDARD.lb] = 1
  buttons[STANDARD.start] = 1
  r = readBindings(map, [0, 0, 0, 0], buttons, was)
  assert.equal(r.controls.throttle, 1)
  assert.equal(r.controls.brake, 0, 'a resting finger on the trigger is not braking')
  assert.equal(r.held.clutch, true, 'LB is an on/off clutch, through the keys\' ramp')
  assert.equal(r.controls.clutch, 0)
  assert.deepEqual(r.presses, ['ignition'])
  r = readBindings(map, [0, 0, 0, 0], buttons, was)
  assert.deepEqual(r.presses, [], 'held, not pressed again')
  buttons[STANDARD.start] = 0
  buttons[STANDARD.y] = 1
  buttons[STANDARD.x] = 1
  r = readBindings(map, [0, 0, 0, 0], buttons, was)
  assert.deepEqual(r.presses.sort(), ['down', 'up'])

  // The stick wins over the keys, the pointer over the stick, and all are limited with speed.
  const keys = newKeys()
  const pointer = newPointer()
  const pad = newPad()
  const out = { throttle: 0, brake: 0, clutch: 0, handbrake: 0, steer: 0 }
  keys.steer = 1
  pad.steer = -0.5
  pad.throttle = 0.7
  combineInputs(out, keys, pointer, 20, pad)
  assert.ok(near(out.steer, -0.5 * steerLimit(20)))
  assert.equal(out.throttle, 0.7)
  pointer.steer = 0.25
  combineInputs(out, keys, pointer, 0, pad)
  assert.equal(out.steer, 0.25)
})

test('trackside: a point ahead and to the side, kept while the car comes past, then a hop to the other side', () => {
  const flat = () => 2
  const t = newTrackside()
  const car = { x: 0, y: 0, z: 2, heading: 0 }
  // Driving east at 20 m/s: the point is about 44 m ahead, 7 m to one side, 1.7 m above the ground.
  assert.equal(tracksideStep(t, car, 20, 0, flat), true)
  assert.ok(near(t.x, 44, 1e-9) && near(Math.abs(t.y), TRACKSIDE.side) && near(t.z, 2 + TRACKSIDE.height))
  const first = t.y
  let hops = 0
  for (let x = 0; x < 60; x += 1) {
    car.x = x
    if (tracksideStep(t, car, 20, 0, flat)) hops++
  }
  // Passed by 18 m at x = 62: still the first point at x = 59, then a hop on to the other side.
  assert.equal(hops, 0)
  car.x = 63
  assert.equal(tracksideStep(t, car, 20, 0, flat), true)
  assert.ok(Math.sign(t.y) === -Math.sign(first) && t.x > 63)
  // At sea on one side, it uses the other.
  const sea = (_x: number, y: number) => (y > 0 ? NaN : 0)
  const u = newTrackside()
  for (let i = 0; i < 4; i++) {
    u.ready = false
    tracksideStep(u, { x: 0, y: 0, z: 0, heading: 0 }, 10, 0, sea)
    assert.ok(u.y < 0)
  }
  // Parked: along the heading (north here).
  const v = newTrackside()
  tracksideStep(v, { x: 0, y: 0, z: 0, heading: Math.PI / 2 }, 0, 0, flat)
  assert.ok(near(v.y, TRACKSIDE.ahead.min) && near(Math.abs(v.x), TRACKSIDE.side))
})

test('world to scene: the inverse of the cameras\' scene-to-ground mapping, the car at the origin facing +Z', () => {
  const car = { x: 120, y: -40 }
  const out = { x: 0, y: 0, z: 0 }
  for (const compass of [0, 0.7, 2.5, 4]) {
    const c = Math.cos(compass), s = Math.sin(compass)
    for (const [x, z] of [[3, 10], [-5, 2], [0, -8]]) {
      // TestDriveRig's groundAt: scene (x, z) to world.
      const wx = car.x - x * c + z * s
      const wy = car.y + x * s + z * c
      worldToScene(wx, wy, 7, car, compass, 5, out)
      assert.ok(near(out.x, x, 1e-9) && near(out.z, z, 1e-9) && near(out.y, 2))
    }
    // A point straight ahead along the compass heading is on +Z.
    worldToScene(car.x + 10 * Math.sin(compass), car.y + 10 * Math.cos(compass), 0, car, compass, 0, out)
    assert.ok(near(out.x, 0, 1e-9) && near(out.z, 10, 1e-9))
  }
})

const frame = (over: Partial<SoundFrame> = {}): SoundFrame => ({
  rpm: 850, inputRpm: 0, gear: 'N', engine: 'running', engineTorque: 5, pedals: { throttle: 0 }, speed: 0,
  slip: [0, 0, 0, 0], slipAngle: [0, 0, 0, 0], load: [3400, 3400, 2300, 2300], grounded: [1, 1, 1, 1], surface: [1, 1, 1, 1],
  ...over,
})

test('sound: the engine note follows the revs and grows with load; tyres squeal past their grip on asphalt only', () => {
  const idle = soundMix(frame())
  assert.ok(near(idle.engineHz, (850 / 60) * 1.5), 'the four-stroke three fires one and a half times a turn')
  const m = newMix()
  soundMix(frame({ rpm: 3000, engineTorque: 100, pedals: { throttle: 1 } }), m)
  assert.ok(m.engine > idle.engine + 0.3 && m.tone > idle.tone + 1500, 'louder and brighter at full load')
  const coasting = soundMix(frame({ rpm: 3000, engineTorque: -20 }))
  assert.ok(coasting.engine < m.engine && coasting.tone < m.tone)
  assert.equal(soundMix(frame({ engine: 'off', rpm: 0 })).engine, 0)
  assert.ok(soundMix(frame({ engine: 'cranking', rpm: 200 })).engine > 0, 'turning over on the starter is heard (no separate beep)')

  assert.equal(soundMix(frame({ speed: 20, slipAngle: [0.03, 0.03, 0.02, 0.02] })).squeal, 0, 'cornering within grip is quiet')
  const sliding = soundMix(frame({ speed: 20, slipAngle: [0.2, 0.2, 0.1, 0.1] }))
  assert.ok(sliding.squeal > 0.5)
  const gravel = soundMix(frame({ speed: 20, slipAngle: [0.2, 0.2, 0.1, 0.1], surface: [5, 5, 5, 5] }))
  assert.equal(gravel.squeal, 0)
  assert.ok(gravel.crunch > 0.9 && gravel.road === 0)
  const spinning = soundMix(frame({ speed: 3, slip: [0.6, 0.6, 0, 0] }))
  assert.ok(spinning.squeal > 0.5, 'wheelspin squeals too')
  assert.equal(soundMix(frame({ speed: 0.5, slip: [1, 1, 0, 0] })).squeal, 0, 'not at a standstill')
  assert.ok(gravel.stony === 1 && soundMix(frame({ speed: 20, surface: [8, 8, 8, 8] })).stony === 0, 'gravel has stones, sand none')
  assert.ok(soundMix(frame({ gear: 2, inputRpm: 3000, speed: 10 })).gears > soundMix(frame({ gear: 5, inputRpm: 3000, speed: 10 })).gears, 'the low gears whine most')
  assert.equal(soundMix(frame({ gear: 'N', inputRpm: 900, speed: 10 })).gears, 0)
  assert.ok(soundMix(frame({ speed: 40 })).wind > soundMix(frame({ speed: 20 })).wind * 3)
})

test('trackside on a road: the point stands on the verge, beyond the road\'s edge, along the road\'s own direction', () => {
  // A road running north-east (45°), 4 m half width, everywhere.
  const dir = Math.PI / 4
  const road = (x: number, y: number) => {
    const s = (x + y) / Math.SQRT2
    return { x: s * Math.cos(dir), y: s * Math.sin(dir), heading: dir, half: 4 }
  }
  const t = newTrackside()
  // The car drives along it, a little off centre, its velocity a little off the road's line.
  tracksideStep(t, { x: 1, y: 0, z: 0, heading: dir }, 14, 15, () => 0, road)
  const along = (t.x + t.y) / Math.SQRT2
  const across = (t.y - t.x) / Math.SQRT2
  assert.ok(near(Math.abs(across), 4 + TRACKSIDE.verge, 1e-9), `off the line by ${across}`)
  assert.ok(along > 25)
})
