/**
 * Phase 4: the air system and the brakes (TRUCK.md 3.5, 3.6; section 4 "Braking", "Hill" (spring brakes); phase 4 steps
 * 3 and 4). The scenarios (tests/bench/brakesBench.ts) drive only through the controls. Wheels 1L 1R 2L … 4R (0 to 7).
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AIR, BRAKES, CLUTCH, GEARBOX, TARGETS } from '../src/spec.ts'
import { BODY_STEP, StateLayout, WHEELS } from '../src/sim/contracts.ts'
import { Air, AirEvent, AIR_MESSAGES, Circuit } from '../src/sim/air.ts'
import { AbsMode, BRAKE_MESSAGES, BrakeEvent, Brakes, brakeTorqueAt, drumFade, pedalStage, springShare, through } from '../src/sim/brakes.ts'
import { clutchEngagement } from '../src/sim/clutch.ts'
import { DriveEvent, LockPhase } from '../src/sim/driveline.ts'
import { GearEvent } from '../src/sim/gearbox.ts'
import { LEFT_ON_ICE, airRig, coldStart, longDescent, pumpDown, springHold, stop } from './bench/brakesBench.ts'

const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a.toFixed(4)} vs ${b.toFixed(4)}`)

// ---- The parts on their own ------------------------------------------------------------------------------------------

test('brake torque, fade and the spring brake follow the spec', () => {
  near(brakeTorqueAt(BRAKES.fullBar), BRAKES.torqueAt8Bar, 1e-9, 'torque at 8 bar')
  assert.equal(brakeTorqueAt(BRAKES.pushout), 0, 'nothing until the return springs are overcome')
  assert.equal(drumFade(BRAKES.fadeStart), 1)
  near(drumFade(400), 0.85, 1e-9, 'halfway through the fade')
  near(drumFade(900), BRAKES.fadeMin, 1e-9, 'past the end')
  assert.equal(springShare(0), 1, 'chamber empty: the spring brake on')
  assert.equal(springShare(BRAKES.releaseBar), 0, 'held off from 5.5 bar')
  assert.ok(springShare(3) > 0 && springShare(3) < 1, 'between, partly')
})

test('blending: the pedal\'s first travel calls the engine brake stage by stage, the service brakes only past it', () => {
  assert.equal(pedalStage(0), 0)
  assert.equal(pedalStage(0.03), 1, 'stage 0, the exhaust brake')
  assert.equal(pedalStage(0.07), 2, 'stage 1')
  assert.equal(pedalStage(0.12), 3, 'stage 2')
  assert.equal(pedalStage(0.9), 3)
  const layout = new StateLayout()
  const air = new Air(layout), brakes = new Brakes(layout)
  const buffer = layout.allocate()
  air.bind(layout, buffer)
  brakes.bind(layout, buffer)
  air.reset()
  brakes.reset(false)
  const w = new Float64Array(WHEELS), g = new Float64Array(WHEELS)
  brakes.step(BODY_STEP, { pedal: 0.1, park: 0, stalk: 0, retarderReady: true }, air, w, g)
  assert.equal(brakes.stalk, 3, 'pedal 0.1: stage 2 asked of the engine')
  assert.equal(brakes.service, 0, 'and no service brake yet')
  brakes.step(BODY_STEP, { pedal: 0.1, park: 0, stalk: 0, retarderReady: false }, air, w, g)
  near(brakes.service, 0.1, 1e-12, 'the engine brake cannot act (clutch down): the service brakes answer from the start')
  brakes.step(BODY_STEP, { pedal: 0.03, park: 0, stalk: 3, retarderReady: true }, air, w, g)
  assert.equal(brakes.stalk, 3, 'the driver\'s stalk is the least: the pedal only adds')
  brakes.step(BODY_STEP, { pedal: 1, park: 0, stalk: 0, retarderReady: true }, air, w, g)
  near(brakes.service, 1, 1e-12, 'floored: full service')
  brakes.blendEnabled = false
  brakes.step(BODY_STEP, { pedal: 0.1, park: 0, stalk: 0, retarderReady: true }, air, w, g)
  assert.equal(brakes.stalk, 0, 'blending off: the pedal is the service brakes only')
  near(brakes.service, 0.1, 1e-12, 'blending off')
})

test('anti-compounding: parked with the pedal floored, a rear drum takes the larger force, not the sum', () => {
  const rig = airRig({ kind: 'truck' })
  rig.controls.parkBrake = 1
  rig.controls.brake = 1
  rig.run(1)
  const b = rig.brakes!
  near(b.springTorque(4), BRAKES.springTorque, 1, 'spring brake fully on')
  near(b.capacity(4), brakeTorqueAt(b.chamber(4)), 1e-9, 'rear capacity is the service brake\'s alone')
  assert.ok(b.capacity(4) < brakeTorqueAt(b.chamber(4)) + BRAKES.springTorque - 1000)
})

// ---- Air -------------------------------------------------------------------------------------------------------------

test('cold start: the service circuits fill first, parking opens at 6.0 bar, auxiliary at 6.5, the governor cuts out at 8.5', () => {
  const { rig, rec, at } = coldStart(1200, 300)
  const t = rec.column('t'), gal = rec.column('gallery'), pk = rec.column('pPark'), pa = rec.column('pAux')
  // The valves open on the gallery's pressure (the service tanks run a little below it while they fill).
  const k = t.findIndex((x) => x >= at.parkingOpens)
  near(gal[k], AIR.parkingOpen, 0.1, 'parking opened with the gallery at')
  const j = t.findIndex((x) => x >= at.auxOpens)
  near(gal[j], AIR.auxOpen, 0.1, 'auxiliary opened with the gallery at')
  assert.ok(at.parkingOpens < at.auxOpens, 'parking before auxiliary')
  for (let i = 0; i < t.length; i++) if (t[i] < at.parkingOpens - 1) assert.ok(pk[i] < 0.05 && pa[i] < 0.05)
  // Times at 1,200 rpm against phase 0's hand calculation (3.4 min to release, 3.8 to cut-out): the valve lets the empty
  // parking tank take most of the flow once it opens, so it releases sooner.
  assert.ok(at.released > 120 && at.released < 240, `spring brakes released after ${(at.released / 60).toFixed(2)} min`)
  assert.ok(at.cutOut > 180 && at.cutOut < 280, `cut-out after ${(at.cutOut / 60).toFixed(2)} min`)
  const a = rig.airSystem!
  for (let c = 0; c < 4; c++) assert.ok(a.pressure(c) > AIR.cutIn && a.pressure(c) <= AIR.cutOut + 1e-9, `circuit ${c} at ${a.pressure(c).toFixed(2)}`)
  assert.equal(a.loaded, false, 'unloaded after cut-out')
})

test('the spring brakes hold until the parking circuit reaches 5.5 bar, and let go by then', () => {
  const { rec, at } = coldStart(1200, 220)
  const t = rec.column('t'), pk = rec.column('pPark'), st = rec.column('springT'), lamp = rec.column('lamp')
  for (let i = 0; i < t.length; i++) {
    if (pk[i] < BRAKES.releaseBar - 0.1) assert.ok(st[i] > 0 && lamp[i] === 1, `at ${t[i]} s with ${pk[i].toFixed(2)} bar the spring brake must hold`)
  }
  const k = t.findIndex((x) => x >= at.released)
  assert.ok(pk[k] >= BRAKES.releaseBar, `released with ${pk[k].toFixed(2)} bar in the parking circuit`)
  assert.ok(pk[k] < BRAKES.releaseBar + 0.5, 'and not long after it got there (the chambers\' lag)')
})

test('the governor: loads at 7.2 bar, unloads at 8.5 with the dryer\'s purge', () => {
  const rig = airRig({ kind: 'truck' })
  const a = rig.airSystem!
  assert.equal(a.loaded, false)
  let cutIn = NaN, cutOut = NaN, purged = false
  let apps = 0
  // Brake until the compressor comes on, then fast idle on the hand throttle to fill (162 l from 7.2 to 8.5 bar).
  rig.run(90, () => {
    if (a.event === AirEvent.cutIn && Number.isNaN(cutIn)) cutIn = a.gallery
    if (a.event === AirEvent.cutOut && Number.isNaN(cutOut)) cutOut = a.gallery
    if (a.purging) purged = true
    // Brake hard every 2 s until the compressor has come on.
    if (Number.isNaN(cutIn)) {
      const phase = rig.time % 2
      rig.controls.brake = phase < 1 ? 1 : 0
      if (phase < 1e-3) apps++
    } else {
      rig.controls.brake = 0
      rig.controls.handThrottle = 1500
    }
  })
  near(cutIn, AIR.cutIn, 0.02, 'loaded at')
  near(cutOut, AIR.cutOut, 0.02, 'unloaded at')
  assert.ok(purged, 'the dryer purged at cut-out')
  assert.ok(apps >= 2, `${apps} applications to bring it in`)
})

test('pumping the brakes down, engine off: the first application takes 0.43 bar (the circuits share above 7), the warning after 10 to 12', () => {
  const { apps, after, rig } = pumpDown()
  // Each application fills eight 1 l chambers to the tank's pressure. Above 7 bar the four tanks and the gallery (162 l)
  // share it: 2 × 4 × 8.5 × 60/64 / 162 ≈ 0.39 to 0.45 bar (phase 0's hand calculation, each service circuit alone: 0.53).
  near(AIR.cutOut - after[1], 0.43, 0.03, 'first application')
  // Below 7 bar each service circuit is on its own, as phase 0 had it throughout (9 applications).
  assert.ok(apps >= 10 && apps <= 12, `${apps} applications`)
  assert.ok(rig.airSystem!.lowWarning)
  assert.ok(rig.airSystem!.frontService < AIR.lowWarning && rig.airSystem!.frontService > AIR.lowWarning - 0.6)
})

test('low air: the lamp below 5.0 bar, off above 5.2; a leaking parking circuit puts the spring brakes on by itself', () => {
  const rig = airRig({ kind: 'truck' })
  rig.controls.key = 0
  const a = rig.airSystem!, b = rig.brakes!
  // A burst: 20 bar·l a second. The protection valve feeds it from the others down to its closing pressure (about 6 bar:
  // they keep that), then the parking tank empties on its own.
  a.setLeak(Circuit.parking, 20)
  let lowAirEvent = false, said = ''
  rig.run(60, () => {
    if (b.event === BrakeEvent.springLowAir) {
      lowAirEvent = true
      said = BRAKE_MESSAGES[b.event]
    }
  })
  assert.ok(lowAirEvent, 'the spring brakes came on by themselves')
  assert.match(said, /spring brakes are coming on/)
  assert.ok(a.parking < BRAKES.releaseBar)
  assert.ok(b.springTorque(4) > 0 && b.springLamp)
  assert.ok(a.frontService > AIR.parkingOpen - 0.3 && a.rearService > AIR.parkingOpen - 0.3, 'the service circuits kept their air')
  // The lamp on the service circuits.
  a.setPressure(Circuit.serviceFront, 4.9)
  rig.run(0.01)
  assert.ok(a.lowWarning)
  assert.match(AIR_MESSAGES[AirEvent.lowOn], /Low air/)
  a.setPressure(Circuit.serviceFront, 5.1)
  rig.run(0.01)
  assert.ok(a.lowWarning, 'still on at 5.1 (hysteresis)')
  a.setPressure(Circuit.serviceFront, 5.3)
  rig.run(0.01)
  assert.ok(!a.lowWarning, 'off above 5.2')
})

test('above 7 bar the circuits share one store: the auxiliary used, the service circuits make it up', () => {
  const layout = new StateLayout()
  const air = new Air(layout)
  air.bind(layout, layout.allocate())
  air.reset()
  air.take(Circuit.auxiliary, 20, 1) // 1 bar out of the 20 l tank
  for (let i = 0; i < 2000; i++) air.step(BODY_STEP, { rpm: 0, horn: 0, clutch: 0 })
  assert.ok(air.auxiliary > 8.0, `auxiliary back to ${air.auxiliary.toFixed(2)}`)
  assert.ok(air.frontService < AIR.cutOut - 0.05, 'from the others')
  // Below 7 bar each keeps its own: a burst auxiliary does not empty the brakes.
  air.reset()
  for (const c of [0, 1, 2, 3]) air.setPressure(c, 6.8)
  air.gallery = 6.8
  air.setLeak(Circuit.auxiliary, 200)
  for (let i = 0; i < 5000; i++) air.step(BODY_STEP, { rpm: 0, horn: 0, clutch: 0 })
  assert.ok(air.auxiliary < 0.5, 'the auxiliary emptied')
  assert.ok(air.frontService > 6.5 && air.rearService > 6.5 && air.parking > 6.5, 'the brakes kept their air')
})

// ---- Users refuse below their pressure ----------------------------------------------------------------------------------

test('the range and splitter refuse without air, shift once the auxiliary circuit has 5 bar, and each shift takes its air', () => {
  const rig = airRig({ kind: 'truck' }, 0, 0, { cold: true })
  rig.controls.handThrottle = 1500
  rig.controls.range = 1
  rig.controls.split = 1
  let said = false
  rig.run(2, () => { if (rig.gearbox.event === GearEvent.airLow) said = true })
  assert.equal(rig.gearbox.range.actual, 0, 'no air: the range stays low')
  assert.equal(rig.gearbox.split.actual, 0, 'and the splitter lo')
  assert.ok(said, 'and says so')
  let shiftedAt = NaN, splitAt = NaN
  rig.run(240, () => {
    if (Number.isNaN(shiftedAt) && rig.gearbox.range.actual === 1) shiftedAt = rig.airSystem!.auxiliary
    if (Number.isNaN(splitAt) && rig.gearbox.split.actual === 1) splitAt = rig.airSystem!.auxiliary
  })
  assert.ok(shiftedAt >= GEARBOX.rangeMinBar - 0.2, `range shifted with ${shiftedAt.toFixed(2)} bar`)
  assert.ok(splitAt >= GEARBOX.splitMinBar - 0.2, `splitter shifted with ${splitAt.toFixed(2)} bar`)
  rig.controls.split = 0
  rig.run(1)
  // Air per shift: hold the compressor off and count.
  const a = rig.airSystem!
  rig.controls.handThrottle = 0
  rig.controls.key = 0
  rig.run(1)
  const before = a.used(Circuit.auxiliary)
  const p = a.auxiliary
  rig.controls.split = 1
  rig.run(1)
  near(a.used(Circuit.auxiliary) - before, AIR.use.splitter * p, 0.02, 'a splitter shift')
  const before2 = a.used(Circuit.auxiliary)
  rig.controls.range = 0
  rig.run(1)
  near(a.used(Circuit.auxiliary) - before2, AIR.use.range * a.auxiliary, 0.05, 'a range shift')
})

test('the locks and the front drive refuse without air, go in once there is 5 bar, and each takes its air', () => {
  const rig = airRig({ kind: 'truck' }, 0, 0, { cold: true })
  rig.controls.handThrottle = 1500
  rig.controls.locks = 1
  let said = false
  rig.run(2, () => { if (rig.driveline.event === DriveEvent.airLow) said = true })
  assert.equal(rig.driveline.lockLamps, 0, 'no air: no lock')
  assert.ok(said)
  rig.run(240)
  assert.equal(rig.driveline.lockLamps, 0b111, 'with air the longitudinal locks are in')
  const a = rig.airSystem!
  rig.controls.key = 0
  rig.controls.handThrottle = 0
  rig.run(1)
  const before = a.used(Circuit.auxiliary)
  const p = a.auxiliary
  rig.controls.locks = 3
  rig.run(1)
  assert.equal(rig.driveline.lockPhase(3), LockPhase.in)
  near(a.used(Circuit.auxiliary) - before, 4 * AIR.use.lock * p, 0.05, 'four more locks')
})

test('the clutch assist: with no air the pedal reaches 90 %, the clutch still frees but the clutch brake is out of reach', () => {
  const rig = airRig({ kind: 'truck' }, 0, 0, { cold: true })
  rig.controls.key = 0
  rig.controls.clutch = 1
  let heavy = false
  rig.run(0.1, () => { if (rig.airSystem!.event === AirEvent.clutchHeavy) heavy = true })
  near(rig.clutchPedal, AIR.clutchNoAir, 1e-12, 'pedal travel')
  assert.equal(clutchEngagement(rig.clutchPedal), 0, 'the clutch is free')
  assert.equal(rig.clutch.brakeCapacity(rig.clutchPedal, true), 0, 'no clutch brake')
  assert.ok(heavy, 'reported')
  const full = airRig({ kind: 'truck' })
  full.controls.clutch = 1
  full.run(0.1)
  assert.equal(full.clutchPedal, 1)
  assert.equal(full.clutch.brakeCapacity(full.clutchPedal, true), CLUTCH.brakeTorque)
})

// ---- Stopping -----------------------------------------------------------------------------------------------------------

test('80 to 0 km/h, empty, dry asphalt, ABS: within 45 m, the chambers\' lag about 0.3 s, both sides alike', () => {
  const r = stop({ kmh: 80, abs: true })
  assert.ok(r.distance <= TARGETS.stop80, `${r.distance.toFixed(1)} m`)
  assert.ok(r.distance > 30, 'and not shorter than the tyres allow')
  assert.equal(r.rig.speed, 0)
  // Stopped, it stays stopped: the tyres rock it back a few centimetres at most (a slide that has ended does not push).
  assert.ok(Math.abs(r.rollBack) < 0.1, `rolled back ${r.rollBack.toFixed(3)} m`)
  const locked0 = stop({ kmh: 80, abs: false })
  assert.ok(Math.abs(locked0.rollBack) < 0.1, `locked wheels: rolled back ${locked0.rollBack.toFixed(3)} m`)
  // The lag, now the valves' and pipes' own: from the pedal at 0.2 s, more than half of its demand at 0.1 s, nearly all by 0.3 s.
  const t = r.rec.column('t'), ch = r.rec.column('chFront'), d = r.rec.column('demandF')
  const at = (s: number) => t.findIndex((x) => x >= 0.2 + s - 1e-9)
  near(ch[at(0.1)] / d[at(0.1)], 0.6, 0.08, 'chamber after 0.1 s')
  assert.ok(ch[at(0.3)] / d[at(0.3)] > 0.9 || r.rec.column('absFront')[at(0.3)] !== AbsMode.off, 'after 0.3 s')
  // ABS acted, and no wheel stayed locked above walking pace.
  assert.ok(r.rig.brakes!.absCycles > 8)
  const kmh = r.rec.column('kmh')
  for (let w = 0; w < WHEELS; w++) {
    const slip = r.rec.column(`slip${w}`)
    let locked = 0
    for (let i = 0; i < t.length; i++) if (kmh[i] > 10 && slip[i] > 0.9) locked += 0.01
    assert.ok(locked < 0.15, `wheel ${w} locked for ${locked.toFixed(2)} s`)
  }
  // Straight: the yaw moment from the brakes stays small (both sides brake alike on even ground). The line itself needs
  // the chassis (phase 6) and is checked in phase 7.
  assert.ok(Math.abs(r.yawPeak) < 500, `yaw ${r.yawPeak.toFixed(0)} N·m`)
})

test('ABS on a split surface (left wheels on ice): the ice wheels kept turning, a shorter stop than locked', () => {
  const withAbs = stop({ kmh: 60, abs: true, grip: LEFT_ON_ICE })
  const without = stop({ kmh: 60, abs: false, grip: LEFT_ON_ICE })
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length
  const iceAbs = mean(withAbs.rec.column('slip0')), iceLocked = mean(without.rec.column('slip0'))
  assert.ok(iceAbs < 0.25, `ice wheel slip with ABS ${iceAbs.toFixed(2)}`)
  assert.ok(iceLocked > 0.4, `without ${iceLocked.toFixed(2)}`)
  assert.ok(withAbs.distance < without.distance, `${withAbs.distance.toFixed(1)} m against ${without.distance.toFixed(1)} m`)
  assert.ok(withAbs.yawPeak < 0, 'the asphalt side pulls the truck right (the chassis will steer against it)')
})

test('ABS stands down at walking pace, so the truck comes to rest and the wheels hold', () => {
  const r = stop({ kmh: 20, abs: true })
  assert.equal(r.rig.speed, 0)
  for (let w = 0; w < WHEELS; w++) assert.equal(r.rig.brakes!.absMode(w), AbsMode.off)
  assert.ok(r.rig.brakes!.chamber(0) > 7, 'the pedal still holds it')
})

// ---- Spring brakes on a grade -------------------------------------------------------------------------------------------

test('spring brakes hold: empty 25 % facing uphill and 18 % facing downhill, laden 18 % either way', () => {
  const cases: [number, number, string][] = [
    [0, TARGETS.springHoldUp, 'empty, facing up'],
    [0, -TARGETS.springHoldDown, 'empty, facing down'],
    [2, TARGETS.springHoldLaden, 'laden, facing up'],
    [2, -TARGETS.springHoldLaden, 'laden, facing down'],
  ]
  for (const [ballast, grade, what] of cases) {
    const r = springHold(ballast, grade)
    assert.ok(r.moved < 0.05, `${what}: crept ${r.moved.toFixed(3)} m`)
    near(r.speed, 0, 1e-3, `${what}: speed`)
  }
})

test('spring brakes: where they cannot hold, as phase 0 worked out (empty facing down 25 %, laden 25 %)', () => {
  assert.ok(springHold(0, -0.25).moved > 1, 'empty facing downhill on 25 %: the light bogie slides')
  assert.ok(springHold(2, 0.25).moved > 1, 'laden on 25 %: the brakes are not strong enough')
})

// ---- Valves and pipes (task 13 phase 6) -----------------------------------------------------------------------------------

test('from the pedal floored to full braking: 0.3 s give or take 0.05, front and rear; letting go as quick', () => {
  const rig = airRig({ kind: 'truck' })
  rig.run(0.5)
  const b = rig.brakes!
  rig.controls.brake = 1
  const full = [NaN, NaN]
  const t0 = rig.time
  rig.run(1, () => { for (const c of [0, 1]) if (Number.isNaN(full[c]) && b.chamber(4 * c) >= 0.95 * b.demand(c)) full[c] = rig.time - t0 })
  for (const c of [0, 1]) near(full[c], 0.3, 0.05, `circuit ${c} at 95 %`)
  // The signal leads the relay's pipe, and that the chamber.
  rig.controls.brake = 0
  const p = b.chamber(0)
  rig.run(0.02)
  assert.ok(b.signal(0) < b.line(0) && b.line(0) < b.chamber(0), `${b.signal(0)}, ${b.line(0)}, ${b.chamber(0)}`)
  rig.run(0.33)
  assert.ok(b.chamber(0) < 0.05 * p && b.chamber(4) < 0.05 * p, `let go: ${b.chamber(0)}, ${b.chamber(4)}`)
})

test('no air is lost or made: what a stop with ABS takes from each tank is what its pipes and chambers hold and have let out', () => {
  for (const abs of [true, false]) {
    const { rig } = stop({ kmh: 80, abs })
    for (const c of [0, 1]) {
      const took = rig.airSystem!.used(c), went = rig.brakes!.held(c) + rig.brakes!.vented(c)
      assert.ok(took > 20 && Math.abs(took - went) < 1e-6 * took, `circuit ${c}: ${took} against ${went}`)
    }
  }
})

test('an opening chokes: past about twice the pressure behind it, more drop passes no more air', () => {
  assert.equal(through(10, 2, 1.5), 5)
  assert.equal(through(10, 8, 0), through(10, 8, 2))
  assert.equal(through(10, 1, 2), 0)
})

test('one circuit burst: its wheels lose their brakes, the other half still stops the truck', () => {
  const rig = airRig({ kind: 'truck' })
  rig.controls.key = 0
  rig.airSystem!.setLeak(Circuit.serviceFront, 60)
  rig.run(40)
  assert.ok(rig.airSystem!.frontService < 0.5, `front ${rig.airSystem!.frontService}`)
  assert.ok(rig.airSystem!.rearService > 5.5, `rear ${rig.airSystem!.rearService}`)
  rig.controls.brake = 1
  rig.run(1)
  assert.ok(rig.brakes!.chamber(0) < 0.5 && rig.brakes!.chamber(4) > 5, `${rig.brakes!.chamber(0)}, ${rig.brakes!.chamber(4)}`)
})

// ---- Heat ---------------------------------------------------------------------------------------------------------------

test('a long descent laden: the service brakes alone heat the drums, the engine brake keeps them cool', () => {
  const hot = longDescent(false, 4)
  const cool = longDescent(true, 4)
  assert.ok(hot.maxDrum > 150, `service only: ${hot.maxDrum.toFixed(0)} °C after 4 km`)
  assert.ok(cool.maxDrum < 40, `engine brake: ${cool.maxDrum.toFixed(0)} °C`)
  assert.ok(hot.maxKmh < 63 && cool.maxKmh < 63, 'both held about 60 km/h')
  assert.ok(cool.meanPedal < 0.02, 'with stage 2 the pedal stays up')
})

test('hot drums fade: past 300 °C the same pressure stops less, and it is said', () => {
  const rig = airRig({ kind: 'truck' }, 0, 30)
  const b = rig.brakes!
  rig.controls.brake = 0.5
  rig.run(0.5)
  const cold = b.capacity(0) / brakeTorqueAt(b.chamber(0))
  near(cold, 1, 1e-9, 'cold')
  for (let w = 0; w < WHEELS; w++) b.setDrumTemp(w, 400)
  let said = ''
  rig.run(0.01, () => { if (b.event === BrakeEvent.fade) said = BRAKE_MESSAGES[b.event] })
  near(b.capacity(0) / brakeTorqueAt(b.chamber(0)), drumFade(b.drumTemp(0)), 1e-3, 'faded (the drum cooling a little meanwhile)')
  assert.ok(b.capacity(0) / brakeTorqueAt(b.chamber(0)) < 0.87)
  assert.match(said, /hot and fading/)
})

// ---- Same input, same drive ---------------------------------------------------------------------------------------------

test('same input, same drive: a stop with ABS and a refill give the same buffer to the last digit', () => {
  const a = stop({ kmh: 60, abs: true, grip: LEFT_ON_ICE })
  const b = stop({ kmh: 60, abs: true, grip: LEFT_ON_ICE })
  assert.deepEqual(Array.from(a.rig.buffer), Array.from(b.rig.buffer))
})
