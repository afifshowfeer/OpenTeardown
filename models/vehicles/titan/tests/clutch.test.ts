/**
 * Phase 1: the clutch (TRUCK.md 3.2): bite, capacity, heat and fade, and the clutch brake; and a laden hill start on the
 * bench's rolling road, where the clutch slips and heats.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CLUTCH, ENGINE } from '../src/spec.ts'
import { Clutch, ClutchEvent, clutchEngagement, clutchFade } from '../src/sim/clutch.ts'
import { StateLayout } from '../src/sim/contracts.ts'
import { RPM } from '../src/sim/table.ts'
import { hillStart } from './bench/engineBench.ts'
import { Powertrain, newRigInputs } from './bench/lib/powertrain.ts'

function clutch() {
  const layout = new StateLayout()
  const c = new Clutch(layout)
  c.bind(layout, layout.allocate())
  c.reset()
  return c
}

test('engagement: nothing above 85 % of the pedal, a gentle build, full clamp at 10 %', () => {
  assert.equal(clutchEngagement(1), 0)
  assert.equal(clutchEngagement(CLUTCH.biteStart), 0)
  assert.equal(clutchEngagement(0.1), 1)
  assert.equal(clutchEngagement(0), 1)
  let last = 0
  for (let p = 1; p >= 0; p -= 0.01) {
    const e = clutchEngagement(p)
    assert.ok(e >= last - 1e-12, 'never less clamp as the pedal comes up')
    last = e
  }
  assert.ok(clutchEngagement(0.6) < 0.2, 'just past the bite it only drags')
})

test('capacity: 3,200 N·m, enough for the engine with margin; tanh in slip; it fades only past 350 °C', () => {
  const c = clutch()
  assert.ok(Math.abs(c.computeTorque(0, 100, 0) - CLUTCH.capacity) < 1)
  assert.ok(CLUTCH.capacity >= 1.3 * Math.max(...ENGINE.torqueCurve.nm), 'holds peak torque with 30 % to spare')
  assert.ok(Math.abs(c.computeTorque(0, 0, 100) + CLUTCH.capacity) < 1, 'both ways')
  assert.equal(c.computeTorque(0, 50, 50), 0, 'no slip, no torque')
  assert.equal(c.computeTorque(1, 100, 0), 0, 'pressed, none')
  assert.equal(clutchFade(CLUTCH.damageC), 1)
  assert.ok(clutchFade(CLUTCH.damageC + 100) < 0.85)
  assert.equal(clutchFade(1000), CLUTCH.fadeMin)
})

test('heat: slipping work warms the plates by work over heat capacity; one warning at 250 °C; it cools', () => {
  const c = clutch()
  const h = 1 / 4000
  // 1,000 N·m slipping at 50 rad/s: 50 kW for 2 s, 100 kJ, about 5.6 K (less a little cooling).
  for (let i = 0; i < 8000; i++) {
    c.computeTorque(0.5, 50, 0)
    c.heat(h, 50, 0, 0, false)
  }
  const work = Math.abs(c.torque) * 50 * 2
  const rise = c.temperature - CLUTCH.ambientC
  assert.ok(Math.abs(rise - work / CLUTCH.heatCapacity) < 0.05 * rise + 0.1, `rise ${rise.toFixed(2)} K for ${(work / 1000).toFixed(0)} kJ`)
  c.temperature = CLUTCH.warnC - 0.01
  let warnings = 0
  for (let i = 0; i < 4000; i++) {
    c.computeTorque(0, 100, 0)
    c.heat(h, 100, 0, 0, false)
    if (c.event === ClutchEvent.hot) warnings++
  }
  assert.equal(warnings, 1, 'warned once')
  const hot = c.temperature
  for (let i = 0; i < 40000; i++) {
    c.computeTorque(1, 100, 100)
    c.heat(h, 100, 100, 0, false)
  }
  assert.ok(c.temperature < hot, 'cools')
})

test('clutch brake: in the last 5 % of the pedal, in neutral only, it stops the input shaft from 1,000 rpm', () => {
  const c = clutch()
  assert.equal(c.brakeCapacity(0.94, true), 0)
  assert.equal(c.brakeCapacity(1, true), CLUTCH.brakeTorque)
  assert.equal(c.brakeCapacity(1, false), 0, 'not in gear')

  const p = new Powertrain({ kind: 'free' })
  p.engine.startRunning()
  p.input = 1000 / RPM
  p.run(3, () => newRigInputs({ clutch: 0.9 }))
  assert.ok(p.input * RPM > 950, `pedal at 90 %: the shaft spins on (${(p.input * RPM).toFixed(0)} rpm)`)
  let stopped = -1
  p.run(3, () => newRigInputs({ clutch: 1 }), () => { if (stopped < 0 && Math.abs(p.input) < 0.01) stopped = p.time - 3 }, 0.001)
  assert.ok(stopped > 0 && stopped < 2, `floored: stopped in ${stopped.toFixed(2)} s`)
  assert.ok(Math.abs(p.input) < 1e-3, 'and held')
})

test('clutch brake used while the truck rolls is reported once, and heats its disc', () => {
  const c = clutch()
  let reports = 0
  for (let i = 0; i < 4000; i++) {
    c.computeTorque(1, 60, 80)
    c.heat(1 / 4000, 60, 80, c.brakeCapacity(1, true), true)
    if (c.event === ClutchEvent.clutchBrakeMoving) reports++
  }
  assert.equal(reports, 1)
  assert.ok(c.brakeTemperature > CLUTCH.ambientC + 1)
})

test('hill start, laden, 25 % in L: the clutch takes it with some heat, no stall, and climbs at the crawl speed', () => {
  const { p } = hillStart(3, 0, 8, 1, 900)
  assert.ok(p.engine.running, 'no stall')
  assert.ok(p.speedKmh > 1, `climbing at ${p.speedKmh.toFixed(2)} km/h`)
  const rise = p.clutch.temperature - CLUTCH.ambientC
  assert.ok(rise > 1 && p.clutch.temperature < CLUTCH.warnC, `plates ${p.clutch.temperature.toFixed(1)} °C`)
})
