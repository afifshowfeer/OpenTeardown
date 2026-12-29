/**
 * The help level Realistic: the 18-speed with its matching done for the driver (assists.ts `realSync`, gearbox.ts `synchro`), its
 * procedures kept. One press of the clutch for a main shift; the range preselected by the driver and changed in neutral; the
 * splitter preselected and changed as the accelerator lifts, with no clutch. Every drive here works only the pedals' keys, the
 * lever, the switch and the button, through driveHand.ts, as a player does.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { BODY_STEP } from '../src/sim/contracts.ts'
import { Assist, ASSIST_NAMES, ASSIST_ORDER } from '../src/sim/assists.ts'
import { Truck } from '../src/sim/truck.ts'
import { GearEvent, MAIN_R } from '../src/sim/gearbox.ts'
import { Driver, gearName, stepsFor } from '../src/sim/driveHand.ts'
import { shiftHint } from '../src/sim/shiftHints.ts'

const FLAT = flatGround(0)
const GRINDS = (1 << GearEvent.knock) | (1 << GearEvent.refused) | (1 << GearEvent.syncClutch) | (1 << GearEvent.syncFast)

function rig(o: { gear?: number; kmh?: number; ballast?: 0 | 1 | 2; assist?: number } = {}) {
  const assist = o.assist ?? Assist.real
  const truck = new Truck({ ballast: o.ballast ?? 0 })
  truck.reset(FLAT, 0, 0, Math.PI / 2, { gear: o.gear ?? 0, kmh: o.kmh ?? 0, running: true, parked: false, assist })
  const driver = new Driver(assist)
  driver.takeFrom(truck)
  const carry = { t: 0 }
  const seen = { events: 0 }
  const run = (seconds: number, until?: () => boolean) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      const n = stepsFor(1 / 60, carry)
      driver.write(n * BODY_STEP, truck, truck.controls)
      for (let k = 0; k < n; k++) {
        truck.step(FLAT)
        seen.events |= truck.gearEvents
      }
      if (until?.()) return true
    }
    return !until
  }
  const gear = () => gearName(truck.gearbox.gear)
  return { truck, driver, run, gear, seen }
}

test('the four levels: every one in the menu once, from the least help to the most', () => {
  assert.deepEqual(ASSIST_ORDER.map((a) => ASSIST_NAMES[a]), ['Ultra Realistic', 'Realistic', 'Helped', 'Automatic'])
  assert.equal(new Set(Object.values(Assist)).size, ASSIST_ORDER.length)
})

for (const ballast of [0, 2] as const) {
  test(`Realistic, ballast ${ballast}: from a standstill up through 1 to 8 and back down, the range preselected, one clutch a shift, no grind or stall`, () => {
    const { truck, driver, run, gear, seen } = rig({ ballast })
    /** As at the keyboard: clutch down, the gear's key, and the clutch key let go again a fifth of a second later. */
    const change = (dir: 1 | -1, want: string) => {
      driver.keys.throttle = false
      driver.keys.clutch = true
      run(0.1)
      driver.shift(dir, truck)
      run(0.2)
      driver.keys.clutch = false
      assert.ok(run(1.6, () => gear() === want), `${want}: in ${gear()} (${driver.note})`)
      driver.keys.throttle = true
    }
    change(1, '1D')
    run(4)
    assert.ok(truck.speedKmh > 3, `away at ${truck.speedKmh.toFixed(1)} km/h`)
    for (let g = 2; g <= 8; g++) {
      run(60, () => truck.engine.rpm > 1700 && truck.clutchPedal < 0.02)
      if (g === 5) {
        // HIGH preselected while still pulling in 4: the box stays in LOW until the lever passes neutral.
        driver.toggleRange(truck)
        run(0.5)
        assert.equal(gear(), '4D')
        assert.equal(truck.gearbox.range.actual, 0)
      }
      change(1, `${g}D`)
      assert.ok(truck.engine.running, `running in ${g}`)
    }
    run(2)
    for (let g = 7; g >= 1; g--) {
      driver.keys.throttle = false
      driver.keys.brake = true
      run(60, () => truck.engine.rpm < 1000)
      driver.keys.brake = false
      if (g === 4) driver.toggleRange(truck)
      change(-1, `${g}D`)
      driver.keys.throttle = false
      run(1.2)
      assert.ok(truck.engine.running, `running in ${g}`)
    }
    assert.equal(seen.events & GRINDS, 0, 'nothing ground, nothing refused')
    assert.equal(truck.gearbox.wear(truck.gearbox.mostWorn), 0, 'and nothing worn')
  })
}

test('Realistic: from 4 up and from 5 down the range must be preselected; + and − never work the switch', () => {
  const a = rig({ gear: 9, kmh: 24 })
  a.driver.keys.clutch = true
  a.run(0.1)
  a.driver.shift(1, a.truck)
  assert.match(a.driver.note, /Select HIGH range first/)
  assert.equal(a.driver.sw.range, 0)
  assert.equal(a.driver.hand.force, 0)
  a.driver.toggleRange(a.truck)
  a.driver.shift(1, a.truck)
  assert.ok(a.run(1.8, () => a.gear() === '5D'), a.gear())
  a.run(0.2)
  a.driver.shift(-1, a.truck)
  assert.match(a.driver.note, /Select LOW range first/)
  a.driver.toggleRange(a.truck)
  a.driver.shift(-1, a.truck)
  assert.ok(a.run(1.8, () => a.gear() === '4D'), a.gear())
  // Preselected too early, + does not jump from 2 to 7.
  const b = rig({ gear: 5, kmh: 12 })
  b.driver.keys.clutch = true
  b.run(0.1)
  b.driver.toggleRange(b.truck)
  b.driver.shift(1, b.truck)
  assert.match(b.driver.note, /back to LOW first/)
  assert.equal(b.driver.hand.force, 0)
})

test('Realistic: 4OD to 5D as drivers do it: HIGH and DIRECT preselected in gear, then clutch, lever, clutch', () => {
  const { truck, driver, run, gear, seen } = rig({ gear: 10, kmh: 26 })
  driver.keys.throttle = true
  run(1)
  driver.toggleRange(truck)
  driver.toggleSplit()
  run(0.6)
  assert.equal(gear(), '4OD', 'pulling, both wait')
  assert.equal(truck.gearbox.range.actual, 0)
  driver.keys.throttle = false
  driver.keys.clutch = true
  run(0.15)
  driver.slot(2, truck)
  run(0.2)
  driver.keys.clutch = false
  assert.ok(run(2, () => gear() === '5D'), gear())
  assert.equal(seen.events & GRINDS, 0)
})

for (const [from, to, kmh] of [[7, 8, 10], [8, 7, 10], [13, 14, 32], [14, 13, 32], [17, 18, 70], [18, 17, 65], [3, 4, 4]] as const) {
  test(`Realistic: a split ${gearName(from)} to ${gearName(to)} waits for the accelerator to lift, takes a moment, and needs no clutch`, () => {
    const { truck, driver, run, gear, seen } = rig({ gear: from, kmh })
    driver.touch.throttle = 0.4
    run(0.5)
    driver.toggleSplit()
    run(0.5)
    assert.equal(gear(), gearName(from), 'under power the button only preselects')
    assert.equal(shiftHint(truck), 'Release throttle to split gear')
    const t0 = truck.time
    // Off for 0.3 s and on again, as a foot dips: the change finishes by itself.
    driver.touch.throttle = 0
    run(0.3)
    driver.touch.throttle = 0.4
    assert.ok(run(1.5, () => gear() === gearName(to)), `${gear()} at ${truck.rpm.toFixed(0)} rpm`)
    const took = truck.time - t0
    assert.ok(took >= 0.2 && took < 1, `took ${took.toFixed(2)} s`)
    assert.equal(driver.sw.split, truck.gearbox.split.actual)
    assert.equal(truck.controls.clutch, 0, 'the clutch pedal was never touched')
    run(1)
    assert.ok(truck.engine.running)
    assert.equal(seen.events & GRINDS, 0)
  })
}

test('Realistic: a split down past what the engine can turn is held back, and goes once slow enough', () => {
  const { truck, driver, run, gear } = rig({ gear: 14, kmh: 57 })
  driver.toggleSplit()
  run(1)
  assert.equal(gear(), '6OD')
  assert.match(shiftHint(truck), /Too fast to split down/)
  driver.keys.brake = true
  assert.ok(run(10, () => truck.speedKmh < 40))
  driver.keys.brake = false
  driver.touch.throttle = 0.2
  run(0.3)
  driver.touch.throttle = 0
  assert.ok(run(2, () => gear() === '6D'), gear())
})

test('Realistic: a downshift matches the engine by itself: no blip from the driver, and the clutch comes up to equal speeds', () => {
  const { truck, driver, run, gear } = rig({ gear: 15, kmh: 42 })
  run(0.3)
  const before = truck.rpm
  driver.keys.clutch = true
  run(0.15)
  driver.shift(-1, truck)
  assert.ok(run(1.5, () => gear() === '6D'), gear())
  run(0.45)
  const want = truck.gearbox.input * 30 / Math.PI
  assert.ok(want > before + 250, `${want.toFixed(0)} from ${before.toFixed(0)} rpm`)
  assert.ok(Math.abs(truck.rpm - want) < 60, `engine ${truck.rpm.toFixed(0)} rpm, input ${want.toFixed(0)}`)
  assert.equal(truck.controls.throttle, 0, 'the driver\'s foot is off')
})

test('Realistic: with the clutch up a gear is not asked for, but said why; forced on the lever, it is refused without a grind', () => {
  const { truck, driver, run, gear, seen } = rig({ gear: 7, kmh: 13 })
  run(0.3)
  driver.shift(1, truck)
  assert.match(driver.note, /Clutch down first/)
  driver.slot(5, truck)
  assert.match(driver.note, /Clutch down first/)
  assert.equal(driver.hand.force, 0)
  driver.slot(0, truck)
  assert.ok(run(2, () => truck.gearbox.neutral), 'neutral needs no clutch once nothing pushes')
  driver.drag(0, -1, true)
  run(1.5)
  assert.equal(gear(), 'N')
  assert.ok(seen.events & (1 << GearEvent.syncClutch), 'refused, and said why')
  assert.equal(seen.events & (1 << GearEvent.knock), 0)
  // The hand still there, the clutch goes down: out and in again, it goes in.
  driver.drag(0, 0, true)
  driver.keys.clutch = true
  run(0.3)
  driver.drag(0, -1, true)
  assert.ok(run(1.5, () => gear() === '2D'), gear())
})

test('Realistic: a slot far too low for the speed is not gone for; dragged there it is refused; the next one goes in', () => {
  const { truck, driver, run, gear, seen } = rig({ gear: 13, kmh: 50 })
  driver.keys.clutch = true
  run(0.2)
  driver.slot(2, truck)
  assert.match(driver.note, /Too fast for 5D/)
  assert.equal(gear(), '6D', 'still in gear, not left in neutral')
  driver.drag(0, 0, true)
  run(0.3)
  driver.drag(0, 1, true)
  run(0.6)
  assert.ok(seen.events & (1 << GearEvent.syncFast))
  assert.ok(truck.gearbox.neutral)
  driver.drag(0, 0, false)
  driver.slot(3, truck)
  assert.ok(run(1.6, () => gear() === '6D'), gear())
  // And one far too high goes in, with a word.
  const b = rig({ gear: 11, kmh: 20 })
  b.driver.keys.clutch = true
  b.run(0.2)
  b.driver.slot(5, b.truck)
  assert.match(b.driver.note, /8D is too high/)
})

test('Realistic: + twice is two gears; rolling in neutral + finds the slot for the speed; reverse at rest, and + is first again', () => {
  const a = rig({ gear: 5, kmh: 12 })
  a.driver.keys.clutch = true
  a.run(0.1)
  a.driver.shift(1, a.truck)
  a.driver.shift(1, a.truck)
  assert.ok(a.run(1.6, () => a.gear() === '4D'), a.gear())
  a.run(0.1)
  a.driver.slot(0, a.truck)
  a.run(0.5)
  a.driver.shift(1, a.truck)
  assert.ok(a.run(1.6, () => a.truck.gearbox.gear > 3), a.gear())

  const b = rig()
  b.driver.keys.clutch = true
  b.run(0.2)
  b.driver.slot(MAIN_R, b.truck)
  assert.ok(b.run(1.6, () => b.gear() === 'RD'), b.gear())
  b.driver.shift(1, b.truck)
  assert.ok(b.run(1.6, () => b.gear() === '1D'), b.gear())
})

test('LOW range asked for too fast is held back at every level, in neutral, until the speed or the switch allows it', () => {
  for (const assist of [Assist.real, Assist.ultra]) {
    const { truck, driver, run, seen } = rig({ gear: 13, kmh: 50, assist })
    driver.toggleRange(truck)
    driver.keys.clutch = true
    run(0.2)
    driver.slot(0, truck)
    run(1)
    assert.ok(truck.gearbox.neutral)
    assert.equal(truck.gearbox.range.actual, 1, 'still HIGH')
    assert.ok(truck.gearbox.mainshaft * 30 / Math.PI < 2800, 'the mainshaft was not oversped')
    if (assist === Assist.real) assert.match(shiftHint(truck), /Too fast for LOW range/)
    // Pushed for a gear all the same: held at the gate, and said why.
    driver.drag(1, 1, true)
    run(0.6)
    assert.ok(truck.gearbox.neutral)
    assert.ok(seen.events & (1 << GearEvent.rangeFast))
    driver.drag(0, 0, true)
    driver.keys.brake = true
    assert.ok(run(20, () => truck.gearbox.range.actual === 0), 'goes over once slow enough')
    assert.ok(truck.speedKmh > 15 && truck.speedKmh < 34, `${truck.speedKmh.toFixed(1)} km/h`)
  }
})

test('the hints at Realistic: pulling away, up, HIGH range, down, LOW range; none at Ultra Realistic', () => {
  const still = rig()
  still.run(0.1)
  assert.match(shiftHint(still.truck), /lever to LO or 1/)
  const at = (gear: number, kmh: number, throttle: boolean, assist: number = Assist.real, prepare?: (d: Driver) => void) => {
    const r = rig({ gear, kmh, assist })
    r.driver.keys.throttle = throttle
    prepare?.(r.driver)
    r.run(0.15)
    return shiftHint(r.truck)
  }
  assert.equal(at(5, 11, true), 'Shift up to 3D')
  assert.equal(at(9, 21, true), 'Select HIGH range, then shift up to 5D')
  assert.equal(at(10, 25, true), 'Select HIGH range and DIRECT, then shift up to 5D')
  assert.equal(at(9, 21, true, Assist.real, (d) => d.toggleRange()), 'Shift up to 5D')
  assert.equal(at(13, 17, true), 'Shift down to 5D')
  assert.equal(at(11, 12, true), 'Select LOW range, then shift down to 4')
  assert.equal(at(13, 30, true), '', 'in the green band: nothing to say')
  for (const [g, v] of [[5, 11], [9, 21], [13, 17]]) assert.equal(at(g, v, true, Assist.ultra), '')
})

test('Ultra Realistic: the same clutch, gear, clutch is still refused by the bare dogs, and it wears them', () => {
  const { truck, driver, run, gear, seen } = rig({ gear: 7, kmh: 22, assist: Assist.ultra })
  driver.keys.clutch = true
  run(0.1)
  driver.slot(5, truck)
  run(0.3)
  driver.keys.clutch = false
  run(1)
  assert.notEqual(gear(), '4D')
  assert.ok(seen.events & ((1 << GearEvent.refused) | (1 << GearEvent.knock)))
  assert.ok(truck.gearbox.wear(5) > 0, '4/8\'s teeth')
  assert.equal(truck.gearbox.wear(4), 0, 'only the gear tried')
})
