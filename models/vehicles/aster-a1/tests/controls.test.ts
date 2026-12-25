import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  assign, captureStep, defaultPadMap, inputName, newCapture, readBindings, STANDARD, type PadInput, type PadMap,
} from '../src/sim/padBindings.ts'
import { newHeld, newPad } from '../src/sim/testDriveLogic.ts'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { attachGeometry, setGroundLoader, setPad, tick, useTestDrive, whenReady } from '../src/sim/testDriveStore.ts'
import { flatGround } from '@openteardown/drive/world/ground.ts'

// Controller bindings (TEST_DRIVE 7): anything can be bound, pedals and steering analogue or on/off.

const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol
const pedalAxis = (index: number): PadInput => ({ kind: 'axis', index, rest: -1, full: 1 })

test('bindings: a wheel pedal axis (rest −1) is an analogue clutch; a plain button is on/off; triggers stay analogue', () => {
  let map: PadMap = assign(defaultPadMap(), 'clutch', pedalAxis(2))
  assert.equal(map.clutch!.ramp, false, 'an axis is analogue')
  // The default map had axis 2 (right stick) for looking left and right; only the matching direction is taken.
  assert.equal(map.lookRight, null, 'the same axis the same way is taken from the look')
  assert.ok(map.lookLeft, 'the other direction stays')
  const was = {}
  const axes = [0, 0, -1, 0]
  const buttons = new Array(17).fill(0)
  assert.equal(readBindings(map, axes, buttons, was).controls.clutch, 0, 'pedal at rest')
  axes[2] = 0
  assert.ok(near(readBindings(map, axes, buttons, was).controls.clutch, (0.5 - 0.04) / 0.96), 'half way')
  axes[2] = 1
  assert.equal(readBindings(map, axes, buttons, was).controls.clutch, 1)

  // Accelerate on A: a plain button, so on/off through the keys' ramp unless switched to analogue.
  map = assign(map, 'throttle', { kind: 'button', index: STANDARD.a })
  assert.equal(map.throttle!.ramp, true)
  assert.equal(map.driving, null, 'A no longer cycles the camera')
  buttons[STANDARD.a] = 1
  const r = readBindings(map, axes, buttons, was)
  assert.equal(r.held.throttle, true)
  assert.equal(r.controls.throttle, 0)
  assert.equal(assign(map, 'brake', { kind: 'button', index: STANDARD.rt }).brake!.ramp, false, 'a trigger starts analogue')
  map = { ...map, throttle: { ...map.throttle!, ramp: false } }
  assert.equal(readBindings(map, axes, buttons, was).controls.throttle, 1, 'the same button as analogue')

  // Steering on two buttons (on/off) and any action on an axis.
  map = assign(map, 'left', { kind: 'button', index: STANDARD.left })
  map = assign(map, 'recover', { kind: 'axis', index: 5, rest: 0, full: 1 })
  axes[5] = 0.9
  buttons[STANDARD.left] = 1
  const s = readBindings(map, axes, buttons, was)
  assert.equal(s.held.left, true)
  assert.ok(s.presses.includes('recover'))
})

test('learning an input: a button at once; an axis once pushed and let go, which also measures its rest and travel', () => {
  const buttons = new Array(17).fill(0)
  // A pedal the browser reports as 0 until first touched, really resting at −1.
  const axes = [0, 0, 0, 0, 0]
  let c = newCapture(axes, buttons)
  const step = (n = 1) => {
    let got: PadInput | null = null
    for (let i = 0; i < n && !got; i++) got = captureStep(c, axes, buttons, 1 / 60)
    return got
  }
  assert.equal(step(5), null)
  axes[4] = 0.3
  assert.equal(step(5), null, 'a small movement is not enough')
  axes[4] = 1
  assert.equal(step(5), null, 'held down: still waiting for it to be let go')
  axes[4] = -1
  assert.deepEqual(step(30), { kind: 'axis', index: 4, rest: -1, full: 1 })

  // A stick pushed left and let go: rest 0, full −1.
  axes.fill(0)
  c = newCapture(axes, buttons)
  axes[0] = -0.95
  step(3)
  axes[0] = 0.02
  assert.deepEqual(step(30), { kind: 'axis', index: 0, rest: 0, full: -0.95 })

  // A button already down when learning starts counts only once it has been let go and pressed again.
  buttons[3] = 1
  c = newCapture(axes, buttons)
  assert.equal(step(3), null)
  buttons[3] = 0
  step()
  buttons[3] = 1
  assert.deepEqual(step(), { kind: 'button', index: 3 })

  assert.equal(inputName({ kind: 'button', index: STANDARD.lb }, true), 'LB')
  assert.equal(inputName({ kind: 'axis', index: 0, rest: 0, full: -1 }, true), 'Left stick left')
  assert.equal(inputName(pedalAxis(2), false), 'Axis 2 + from -1.0')
})

test('store: an analogue pad clutch pulls away; letting go of a pad button never lets go of a key held on the keyboard', async () => {
  const buffer = readFileSync(new URL('../model.glb', import.meta.url))
  const nodes: { name: string; extras?: Record<string, unknown> }[] =
    JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
  setGroundLoader(async () => flatGround(10))
  attachGeometry(vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras))
  const store = () => useTestDrive.getState()
  store().open()
  const sim = (await whenReady())!
  const run = (seconds: number, each?: () => void) => {
    for (let i = 0; i < seconds * 60; i++) {
      each?.()
      tick(1 / 60)
    }
  }
  store().setAntiStall(false)
  store().ignition()
  run(2.5)
  // Clutch pedal down on the wheel's pedals, first gear, then the clutch fed in as a driver would: lifted while the
  // revs are up, held still when they sag.
  const pad = newPad()
  pad.clutch = 1
  setPad(pad, newHeld())
  run(0.3)
  store().selectGear(1)
  assert.equal(sim.inputs.clutch, 1)
  run(5, () => {
    if (sim.frame.rpm > 1300 || sim.frame.speedKmh > 8) pad.clutch = Math.max(0, pad.clutch - 0.4 / 60)
    pad.throttle = 0.45
    setPad(pad)
  })
  assert.equal(sim.inputs.clutch, 0, 'the clutch all the way up')
  assert.equal(sim.frame.engine, 'running', 'no stall with anti-stall off: the driver fed the clutch in')
  assert.ok(sim.frame.speedKmh > 5, `pulled away to ${sim.frame.speedKmh.toFixed(1)} km/h`)

  // Throttle held on the keyboard and on a pad button bound on/off; the pad button lets go.
  setPad(newPad(), newHeld())
  store().hold('throttle', true)
  setPad(newPad(), { ...newHeld(), throttle: true })
  run(0.5)
  setPad(newPad(), newHeld())
  run(0.5)
  assert.ok(sim.inputs.throttle > 0.9, `the key still holds the accelerator: ${sim.inputs.throttle}`)
  store().hold('throttle', false)
  run(1)
  assert.equal(sim.inputs.throttle, 0)
})
