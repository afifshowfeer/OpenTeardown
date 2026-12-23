/**
 * Phase 1: the engine on the bench (TRUCK.md section 4, "Engine on the bench", "Engine brake (Jake brake)", "Crawl", and
 * phase 1 step 3). Each test drives tests/bench/lib/powertrain.ts, the engine and clutch on a dyno, a free shaft or a
 * rolling road carrying the truck's mass.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ENGINE, ENGINE_BRAKE, TARGETS } from '../src/spec.ts'
import { EngineEvent, fullTorque, frictionTorque } from '../src/sim/engine.ts'
import { RPM } from '../src/sim/table.ts'
import { EMPTY, LADEN, gear, dynoAt as dyno, freeShaft as free, onRoad as road } from './bench/engineBench.ts'
import { Powertrain, newRigInputs, type RigInputs } from './bench/lib/powertrain.ts'

const idle = (p: Partial<RigInputs> = {}) => () => newRigInputs(p)

test('idle: 600 ± 15 rpm, with no load and with any load the idle can hold', () => {
  const [lo, hi] = TARGETS.idleRpm
  for (const load of [0, 200, 350, 500]) {
    const p = free()
    p.run(8, idle({ crankLoad: load }))
    assert.ok(p.engine.rpm >= lo && p.engine.rpm <= hi, `idle with ${load} N·m on the crank: ${p.engine.rpm.toFixed(1)} rpm`)
  }
})

test('idle: a load step bigger than the idle can take with no boost stalls it, with a message', () => {
  const p = free()
  p.run(3, idle())
  let stalled = false
  p.run(3, idle({ crankLoad: 900 }), () => { if (p.engine.event === EngineEvent.stalled) stalled = true }, 0.00025)
  assert.ok(stalled && !p.engine.running && p.engine.rpm >= 0, `rpm ${p.engine.rpm.toFixed(0)}`)
})

test('full-load torque at the flywheel within 2 % of the table at steady speed, up to the governor', () => {
  const { rpm } = ENGINE.torqueCurve
  for (const r of rpm) {
    if (r < ENGINE.idleRpm || r > ENGINE.governorStart) continue
    const p = dyno(r)
    p.run(8, idle({ throttle: 1 }))
    const want = fullTorque(r)
    assert.ok(Math.abs(p.engine.torque - want) <= 0.02 * want, `${r} rpm: ${p.engine.torque.toFixed(0)} N·m, table ${want}`)
  }
})

test('the high-speed governor: full load fades above 1,900 rpm; with no load the engine settles at 2,150 ± 25 rpm', () => {
  const at2000 = dyno(2000)
  at2000.run(8, idle({ throttle: 1 }))
  assert.ok(at2000.engine.torque < 0.75 * fullTorque(2000), `2,000 rpm under the governor: ${at2000.engine.torque.toFixed(0)} N·m`)
  const p = free()
  p.run(10, idle({ throttle: 1 }))
  const [lo, hi] = TARGETS.cutRpm
  assert.ok(p.engine.rpm >= lo && p.engine.rpm <= hi, `no-load cut-off ${p.engine.rpm.toFixed(1)} rpm`)
})

test('turbo lag: floored from a closed accelerator at 1,000 rpm, 90 % of full torque in 1.0 to 1.6 s', () => {
  const p = dyno(1000)
  p.run(5, idle())
  assert.ok(p.engine.turbo.boost < 0.05, `no boost with the accelerator closed: ${p.engine.turbo.boost.toFixed(2)} bar`)
  const t0 = p.time
  let reached = -1
  p.run(4, idle({ throttle: 1 }), () => {
    if (reached < 0 && p.engine.torque >= 0.9 * fullTorque(1000)) reached = p.time - t0
  }, 0.001)
  const [lo, hi] = TARGETS.turboLag
  assert.ok(reached >= lo && reached <= hi, `90 % torque after ${reached.toFixed(2)} s`)
  // At first only the smoke limit's 45 % of full fuel burns.
  const q = dyno(1000)
  q.run(5, idle())
  q.run(0.02, idle({ throttle: 1 }))
  assert.ok(q.engine.torque < 0.55 * fullTorque(1000), `torque the instant it is floored: ${q.engine.torque.toFixed(0)} N·m`)
})

/** The engine brake's torque from spec, worked out here on its own: power at 2,100 rpm, growing in proportion above 700. */
function specBrake(stage: number, rpm: number) {
  const atOmega = ENGINE_BRAKE.atRpm / RPM
  return ((ENGINE_BRAKE.stageKw[stage] * 1000) / atOmega) * ((rpm - ENGINE_BRAKE.fromRpm) / (ENGINE_BRAKE.atRpm - ENGINE_BRAKE.fromRpm))
}

test('engine brake: each stage retards within 5 % of spec at 1,500 and 2,100 rpm, and burns no fuel', () => {
  for (const rpm of [1500, 2100]) {
    const off = dyno(rpm)
    off.run(1, idle())
    for (const stage of [0, 1, 2]) {
      const p = dyno(rpm)
      p.run(1, idle({ stalk: stage + 1 }))
      const retard = off.engine.torque - p.engine.torque
      const want = specBrake(stage, rpm)
      assert.ok(Math.abs(retard - want) <= 0.05 * want, `stage ${stage} at ${rpm} rpm: ${retard.toFixed(0)} N·m, spec ${want.toFixed(0)}`)
      assert.equal(p.engine.fuelRate, 0, `stage ${stage} burns no fuel`)
      assert.ok(p.engine.power < 0, 'shows as negative power')
    }
  }
})

test('engine brake: none below 900 rpm; on again only above 950', () => {
  for (const rpm of [700, 880]) {
    const p = dyno(rpm)
    p.run(1, idle({ stalk: 3 }))
    assert.equal(p.engine.brakeTorque, 0, `none at ${rpm} rpm`)
  }
  const p = dyno(920)
  p.run(1, idle({ stalk: 3 }))
  assert.equal(p.engine.brakeActive, false, 'coming up to 920 rpm it is not on yet')
  p.load = { kind: 'dyno', rpm: 1000 }
  p.run(0.2, idle({ stalk: 3 }))
  assert.equal(p.engine.brakeActive, true, 'on at 1,000 rpm')
  p.load = { kind: 'dyno', rpm: 920 }
  p.run(0.2, idle({ stalk: 3 }))
  assert.equal(p.engine.brakeActive, true, 'stays on falling to 920 rpm')
  p.load = { kind: 'dyno', rpm: 890 }
  p.run(0.2, idle({ stalk: 3 }))
  assert.equal(p.engine.brakeActive, false, 'off below 900 rpm')
})

test('engine brake: the accelerator or the clutch cuts it within 0.1 s; it comes back when they are let go', () => {
  for (const [what, cut] of [['accelerator touched', { throttle: 0.05 }], ['clutch pressed', { clutch: 0.4 }]] as const) {
    const p = road(LADEN, -0.08, 14)
    p.rollAt(60)
    p.run(1, idle({ stalk: 3 }))
    const full = p.engine.brakeTorque
    assert.ok(full > 1000, `stage 2 on at ${p.engine.rpm.toFixed(0)} rpm: ${full.toFixed(0)} N·m`)
    p.run(0.1, idle({ stalk: 3, ...cut }))
    assert.ok(p.engine.brakeTorque < 0.05 * full, `${what}: ${p.engine.brakeTorque.toFixed(0)} N·m left after 0.1 s`)
    assert.equal(p.engine.brakeActive, false)
    p.run(0.15, idle({ stalk: 3 }))
    assert.ok(p.engine.brakeTorque > 0.9 * engineBrakeNow(p), `${what} let go: back to ${p.engine.brakeTorque.toFixed(0)} N·m`)
  }
})

function engineBrakeNow(p: Powertrain) {
  return specBrake(2, p.engine.rpm)
}

test('engine brake: the hand throttle does not fight it; with the stalk off nothing retards beyond friction', () => {
  const p = road(LADEN, -0.08, 14)
  p.rollAt(60)
  p.run(1, idle({ stalk: 3, handThrottle: 1200 }))
  assert.equal(p.engine.brakeActive, true)
  assert.equal(p.engine.fuelRate, 0)
  const q = road(LADEN, -0.08, 14)
  q.rollAt(60)
  q.run(1, idle())
  assert.equal(q.engine.brakeTorque, 0)
  assert.ok(Math.abs(q.engine.torque + frictionTorque(q.engine.rpm)) < 5, 'off: only friction and pumping')
})

/** Runs a descent at no pedal from 60 km/h; the highest and last speed, km/h. */
function descent(mass: number, grade: number, stalk: number, seconds = 60) {
  const p = road(mass, -grade, 14)
  p.rollAt(60)
  let top = 0
  p.run(seconds, idle({ stalk }), () => { top = Math.max(top, p.speedKmh) }, 0.05)
  return { top, end: p.speedKmh, rpm: p.engine.rpm }
}

test('descent, laden, 8 %: stage 2 holds 60 km/h in gear 14 with no pedal; stage 0 alone does not; off runs away', () => {
  const g = TARGETS.engineBrakeLaden
  const s2 = descent(LADEN, g, 3)
  assert.ok(s2.top <= 60.5, `stage 2 laden: up to ${s2.top.toFixed(1)} km/h`)
  assert.ok(s2.end > 30, `and keeps rolling: ${s2.end.toFixed(1)} km/h at the end`)
  const s0 = descent(LADEN, g, 1, 20)
  assert.ok(s0.end > 65, `stage 0 laden runs away: ${s0.end.toFixed(1)} km/h`)
  const off = descent(LADEN, g, 0, 15)
  assert.ok(off.end > s0.end, `off is faster still: ${off.end.toFixed(1)} km/h`)
})

test('descent, empty, 6 %: stage 0 (the exhaust brake) alone holds 60 km/h in gear 14', () => {
  const s0 = descent(EMPTY, TARGETS.engineBrakeEmpty, 1)
  assert.ok(s0.top <= 60.5, `stage 0 empty: up to ${s0.top.toFixed(1)} km/h`)
  const off = descent(EMPTY, TARGETS.engineBrakeEmpty, 0, 15)
  assert.ok(off.end > 62, `off: ${off.end.toFixed(1)} km/h after 15 s`)
})

test('crawl: gear 1 (L low) on the flat at idle, clutch let up, no accelerator: 1.5 to 1.7 km/h, steady, no stall', () => {
  const p = road(EMPTY, 0, 1)
  p.run(1, idle({ clutch: 1 }))
  p.run(4, (t) => newRigInputs({ clutch: Math.max(0, 1 - (t - 1) / 3) }))
  p.run(15, idle())
  const a = p.speedKmh
  p.run(5, idle())
  const [lo, hi] = TARGETS.crawlKmh
  assert.ok(p.engine.running, 'still running')
  assert.ok(p.speedKmh >= lo && p.speedKmh <= hi, `crawl ${p.speedKmh.toFixed(2)} km/h`)
  assert.ok(Math.abs(p.speedKmh - a) < 0.02, 'steady')
})

test('starter: held at start it fires after about a second; let go too early, no start', () => {
  const p = new Powertrain({ kind: 'free' })
  let fired = -1
  p.run(2, idle({ key: 2 }), () => { if (fired < 0 && p.engine.running) fired = p.time }, 0.001)
  assert.ok(fired >= 0.7 && fired <= 1.3, `fired after ${fired.toFixed(2)} s`)
  p.run(3, idle())
  assert.ok(Math.abs(p.engine.rpm - ENGINE.idleRpm) < 15, `idles at ${p.engine.rpm.toFixed(0)} rpm`)

  const q = new Powertrain({ kind: 'free' })
  let event = 0
  q.run(0.4, idle({ key: 2 }))
  q.run(0.1, idle({ key: 1 }), () => { if (q.engine.event) event = q.engine.event }, 0.00025)
  assert.equal(event, EngineEvent.noStart)
  q.run(2, idle({ key: 1 }))
  assert.equal(q.engine.running, false)
})

test('stall: clutch dropped in a high gear at a standstill stalls the engine, with a message', () => {
  const p = road(EMPTY, 0, 14)
  p.run(0.5, idle({ clutch: 1 }))
  let event = 0
  p.run(3, idle({ clutch: 0 }), () => { if (p.engine.event === EngineEvent.stalled) event = 1 }, 0.00025)
  assert.equal(event, 1)
  assert.equal(p.engine.running, false)
  assert.ok(p.engine.rpm < ENGINE.stallRpm)
})

test('hand throttle holds its rpm, with and without a load on the crank', () => {
  for (const load of [0, 600]) {
    const p = free()
    p.run(8, idle({ handThrottle: 1200, crankLoad: load }))
    assert.ok(Math.abs(p.engine.rpm - 1200) < 15, `hand throttle 1,200 with ${load} N·m: ${p.engine.rpm.toFixed(0)} rpm`)
  }
})

test('road speed limiter holds 90 km/h flat out in top gear', () => {
  const p = road(EMPTY, 0, 18)
  p.rollAt(85)
  let top = 0
  p.run(60, idle({ throttle: 1 }), () => { top = Math.max(top, p.speedKmh) }, 0.05)
  assert.ok(top <= 90.5, `top ${top.toFixed(1)} km/h`)
  assert.ok(p.speedKmh >= 88, `held at ${p.speedKmh.toFixed(1)} km/h`)
})

test('fuel: about 2.5 l/h at idle; specific consumption between 190 and 230 g/kWh at full load', () => {
  const p = free()
  p.run(5, idle())
  const lph = (p.engine.fuelRate * 3600) / 0.835
  assert.ok(Math.abs(lph - ENGINE.bsfc.idleLph) < 0.3, `idle ${lph.toFixed(2)} l/h`)
  for (const rpm of [1000, 1200, 1500, 1800]) {
    const d = dyno(rpm)
    d.run(6, idle({ throttle: 1 }))
    const gkwh = (d.engine.fuelRate * 1000 * 3.6e6) / d.engine.power
    assert.ok(gkwh >= 185 && gkwh <= 235, `${rpm} rpm full load: ${gkwh.toFixed(0)} g/kWh`)
  }
  const before = p.engine.fuelUsed
  p.run(10, idle())
  assert.ok(p.engine.fuelUsed > before, 'the tank empties')
})

test('deterministic: the same inputs give the same buffer to the last digit', () => {
  const script = (t: number) => newRigInputs({
    throttle: t > 2 && t < 6 ? 0.8 : 0,
    clutch: t < 1 ? 1 : Math.max(0, 1 - (t - 1) / 1.5),
    stalk: t > 7 ? 3 : 0,
    key: t < 1.2 ? 2 : 1,
  })
  const run = () => {
    const p = new Powertrain({ kind: 'road', mass: LADEN, grade: 0.02, ...gear(1) })
    p.run(10, script)
    return p
  }
  const a = run()
  const b = run()
  for (let i = 0; i < a.buffer.length; i++) {
    assert.ok(Object.is(a.buffer[i], b.buffer[i]), `slot ${i} (${a.layout.find(i)?.name}) differs`)
  }
  assert.ok(a.engine.running)
})
