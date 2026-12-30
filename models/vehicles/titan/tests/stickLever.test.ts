/**
 * The pad's stick on the gear lever and its camera button (src/sim/stickLever.ts): the knob follows the stick, a gear stays in
 * as the stick springs back, a new push takes it out; the button lends the stick while held, or from click to click.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { Assist } from '../src/sim/assists.ts'
import { BODY_STEP } from '../src/sim/contracts.ts'
import { Driver } from '../src/sim/driveHand.ts'
import { MAIN_L, MAIN_R } from '../src/sim/gearbox.ts'
import { bindings, leverStick, PAD_DEFAULTS, usePadBindings } from '../src/sim/padBindings.ts'
import { StickCamera, StickLever } from '../src/sim/stickLever.ts'
import { Truck } from '../src/sim/truck.ts'

const FLAT = flatGround(0)
const FRAME = 1 / 60

/** A parked truck, clutch down, its lever on a stick. */
function rig(assist: number) {
  const truck = new Truck()
  truck.reset(FLAT, 0, 0, 0, { gear: 0, running: true, parked: true, assist })
  const driver = new Driver(assist)
  driver.takeFrom(truck)
  driver.pad.clutch = 1
  const stick = new StickLever()
  let now = 0, held = false
  const hold = (x: number, y: number, seconds: number) => {
    for (let k = 0; k < Math.round(seconds / FRAME); k++) {
      now += FRAME
      const main = truck.gearbox.main
      const to = stick.step(x, y, main.engaged ? main.gear : 0, now)
      if (to) driver.drag(to.x, to.y, true)
      else if (held) driver.drag(driver.hand.x, driver.hand.y, false)
      held = !!to
      const n = Math.round(FRAME / BODY_STEP)
      driver.write(n * BODY_STEP, truck, truck.controls)
      for (let i = 0; i < n; i++) truck.step(FLAT)
    }
  }
  /** The stick let go: it springs back through every place between. */
  const spring = (x: number, y: number) => {
    for (const k of [0.8, 0.6, 0.45, 0.3, 0.15]) hold(x * k, y * k, FRAME)
    hold(0, 0, 0.5)
  }
  const gear = () => (truck.gearbox.main.engaged ? truck.gearbox.main.gear : 0)
  return { truck, stick, hold, spring, gear }
}

for (const assist of [Assist.real, Assist.helped, Assist.ultra]) {
  test(`every slot goes in under the stick, stays in as it springs back, and comes out at a push across (assist ${assist})`, () => {
    const at: [number, number, number][] = [[0, 1, 2], [0, -1, 3], [0.7, 0.7, 4], [0.7, -0.7, 5], [-0.7, -0.7, MAIN_L], [-0.7, 0.7, MAIN_R]]
    for (const [x, y, main] of at) {
      const r = rig(assist)
      r.hold(0, 0, 1.5)
      r.hold(x, y, 1.5)
      assert.equal(r.gear(), main, `slot ${main} in`)
      r.spring(x, y)
      assert.equal(r.gear(), main, `slot ${main} stays in`)
      r.hold(0.9, 0, 0.6)
      assert.equal(r.gear(), 0, `slot ${main} out to neutral`)
    }
  })
}

test('from slot to slot: straight through the middle, and to another plane after letting go; a wandering stick changes nothing', () => {
  const r = rig(Assist.ultra)
  r.hold(0, 0, 1.5)
  r.hold(0, 1, 1.5)
  r.hold(0.6, 0.7, 0.5)
  assert.equal(r.gear(), 2, 'the walls hold it')
  r.hold(0, -1, 1.5)
  assert.equal(r.gear(), 3, 'pulled through')
  r.spring(0, -1)
  r.hold(0.7, 0.7, 1.5)
  assert.equal(r.gear(), 4, 'across and in')
})

test('in neutral the knob follows the stick both ways along the rail and a little along the slots', () => {
  const r = rig(Assist.ultra)
  r.hold(0.8, 0, 0.5)
  assert.ok(r.truck.shifter.x > 0.9)
  r.hold(-0.4, 0, 0.5)
  assert.ok(Math.abs(r.truck.shifter.x + 0.52) < 0.02)
  r.hold(0, 0.35, 0.5)
  assert.ok(r.truck.shifter.y > 0.25 && r.truck.shifter.y < 0.4)
  r.hold(0, 0, 0.5)
  assert.ok(Math.hypot(r.truck.shifter.x, r.truck.shifter.y) < 0.05, 'let go, back in the middle')
})

test('back from the camera, the stick must pass the middle before it moves the lever', () => {
  const s = new StickLever()
  s.lend()
  assert.equal(s.step(0, 1, 0, 1), null)
  assert.equal(s.select(0, 1), -1)
  s.step(0, 0, 0, 1.1)
  assert.deepEqual(s.step(0, 1, 0, 1.2), { x: 0, y: 1 })
})

test('at Automatic a push selects once: D, N, R, L', () => {
  const s = new StickLever()
  const push = (x: number, y: number) => { s.select(0, 0); return s.select(x, y) }
  assert.deepEqual([push(0, 1), push(0, -1), push(-0.7, 0.7), push(-0.7, -0.7)], [2, 0, MAIN_R, MAIN_L])
  assert.equal(s.select(-0.7, -0.7), -1, 'held, not again')
})

test('the camera button: held, the camera until let go; clicked, until the next click', () => {
  const c = new StickCamera()
  assert.equal(c.release(0), false)
  c.press(1)
  assert.ok(c.on)
  c.release(2)
  assert.ok(!c.on, 'a hold gives it back')
  c.press(3)
  assert.ok(c.release(3.1) && c.on, 'a click keeps it')
  c.press(4)
  assert.ok(c.release(4.1) && !c.on, 'the next gives it back')
})

test('choosing the left stick for the lever moves the steering to the right one, and back', () => {
  const s = usePadBindings.getState()
  s.reset()
  assert.equal(leverStick(bindings()), 1)
  s.setLeverStick(0)
  assert.equal(leverStick(bindings()), 0)
  assert.deepEqual(bindings().steer, { kind: 'axis', index: 2, sign: -1 })
  s.setLeverStick(1)
  assert.deepEqual(bindings(), PAD_DEFAULTS)
  s.reset()
})
