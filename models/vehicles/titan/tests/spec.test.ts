/**
 * Phase 0: the specification holds together, and its hand calculations (tests/bench/handCalc.ts) meet section 4's targets
 * as phase 0 corrected them. If a figure in src/spec.ts changes, these say what it broke.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  AXLE_RATIO, AXLE_Z, BALLAST, FORWARD, GEOMETRY, MASS, PARTS, REVERSE, STEERING, TARGETS, gearboxRatio,
} from '../src/spec.ts'
import { handCalc, kmh } from './bench/handCalc.ts'
import { sprungProps, wholeProps } from '../src/sim/massProps.ts'

const calc = handCalc()
const fig = calc.fig
const within = (x: number, [lo, hi]: readonly number[] | number[], what: string) => assert.ok(x >= lo && x <= hi, `${what}: ${x.toFixed(3)} not in ${lo} to ${hi}`)

test('the layout adds up: axle spacing, overhangs, length, the bogie in the middle of its axles', () => {
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(AXLE_Z[i] - AXLE_Z[i + 1] - GEOMETRY.spacing[i]) < 1e-9, `spacing ${i + 1}`)
  assert.ok(Math.abs(GEOMETRY.bogieZ - (AXLE_Z[2] + AXLE_Z[3]) / 2) < 1e-9)
  assert.ok(Math.abs(AXLE_Z[0] + AXLE_Z[3]) < 1e-9, 'origin midway between axles 1 and 4')
  assert.ok(Math.abs(GEOMETRY.frontOverhang + GEOMETRY.spacing.reduce((a, b) => a + b, 0) + GEOMETRY.rearOverhang - GEOMETRY.length) < 1e-9)
  assert.ok(Math.abs(GEOMETRY.frontZ - GEOMETRY.rearZ - GEOMETRY.length) < 1e-9)
  // Ballast between axles 2 and 4, on the frame behind the cab.
  assert.ok(BALLAST.z - BALLAST.length / 2 > AXLE_Z[3] - 0.5 && BALLAST.z + BALLAST.length / 2 < GEOMETRY.cabBackZ)
})

test('the 18 gears are the published RTLO-18918B ratios, and their speeds at 1,800 rpm', () => {
  // Eaton's table for the 18-speed family (docs/SPEC.md), and km/h at 1,800 rpm, for gears 1 to 18.
  const table = [
    [14.4, 4.7], [12.29, 5.5], [8.56, 7.9], [7.3, 9.3], [6.05, 11.2], [5.16, 13.1], [4.38, 15.5], [3.74, 18.2], [3.2, 21.1],
    [2.73, 24.8], [2.29, 29.7], [1.95, 34.8], [1.62, 41.9], [1.38, 49.2], [1.17, 58.0], [1.0, 68.1], [0.86, 79.0], [0.73, 92.6],
  ]
  assert.equal(FORWARD.length, 18)
  FORWARD.forEach((g, i) => {
    const ratio = gearboxRatio(g.lever, g.range, g.split)
    assert.ok(Math.abs(ratio - table[i][0]) / table[i][0] < 0.006, `gear ${g.gear}: ratio ${ratio.toFixed(3)}`)
    assert.ok(Math.abs(kmh(1800, ratio) - table[i][1]) < 0.15, `gear ${g.gear}: ${kmh(1800, ratio).toFixed(2)} km/h`)
  })
  const rev = [15.06, 12.85, 4.03, 3.43]
  REVERSE.forEach((g, i) => assert.ok(Math.abs(gearboxRatio(g.lever, g.range, g.split) - rev[i]) < 0.06, g.gear))
  assert.ok(Math.abs(AXLE_RATIO - 5.8) < 1e-9)
  // L is in low range only; every split step is the same 17 %.
  assert.ok(FORWARD.filter((g) => g.lever === 'L').every((g) => g.range === 'low'))
})

test('mass from parts: the parts sum to the spec\'s mass, axle loads and centre of mass', () => {
  const whole = wholeProps(0)
  assert.ok(Math.abs(whole.mass - MASS.total) < 1, `parts sum to ${whole.mass} kg`)
  const sprung = sprungProps(0)
  assert.ok(Math.abs(sprung.mass - (MASS.total - 2 * MASS.unsprung.front - 2 * MASS.unsprung.rear)) < 1)
  assert.ok(Math.abs(whole.cg[1] - MASS.cgHeight) < 0.01, `CG height ${whole.cg[1].toFixed(3)}`)
  for (let i = 0; i < 4; i++) {
    const fromParts = fig[`axleFromParts${i + 1}`]
    assert.ok(Math.abs(fromParts - MASS.axleLoad[i]) / MASS.axleLoad[i] < 0.005, `axle ${i + 1}: parts ${fromParts.toFixed(0)}, spec ${MASS.axleLoad[i]}`)
  }
  assert.equal(MASS.axleLoad.reduce((a, b) => a + b, 0), MASS.total)
  assert.ok(PARTS.every((p) => p.mass > 0 && p.size.every((s) => s > 0)))
  // Laden sums, every setting.
  for (const s of [0, 1, 2]) assert.ok(Math.abs(fig[`axleSum${s}`] - (MASS.total + BALLAST.mass[s])) < 1, `ballast ${s}`)
})

test('section 4 targets, by hand: crawl, turbo lag, 0 to 60, top speed', () => {
  within(fig.crawlKmh, TARGETS.crawlKmh, 'crawl in gear 1 at idle, km/h')
  within(fig.turboLag90, TARGETS.turboLag, 'time to 90 % torque at 1,000 rpm, s')
  within(fig.zeroTo60, TARGETS.zeroTo60, '0 to 60 km/h, s')
  assert.ok(fig.topRpm < 1900, 'the limiter, not the governor, holds 90 km/h in gear 18')
  assert.ok(fig.powerAt90 < 338000 * 0.5, 'plenty of power in hand at 90 km/h')
})

test('section 4 targets, by hand: hills, parking, braking, engine brake', () => {
  assert.ok(fig.hillGripEmpty8x8 >= TARGETS.hillEmpty && fig.hillEngineEmptyL >= TARGETS.hillEmpty, 'empty 8x8 in L on 40 %')
  assert.ok(fig.hillGripLaden8x8 >= TARGETS.hillLaden && fig.hillEngineLadenL >= TARGETS.hillLaden, 'laden 8x8 in L on 25 %')
  assert.ok(fig.springEmptyUp >= TARGETS.springHoldUp, `spring brakes, empty, facing uphill: ${fig.springEmptyUp.toFixed(3)}`)
  assert.ok(fig.springEmptyDown >= TARGETS.springHoldDown, `spring brakes, empty, facing downhill: ${fig.springEmptyDown.toFixed(3)}`)
  assert.ok(Math.min(fig.springLadenUp, fig.springLadenDown) >= TARGETS.springHoldLaden, 'spring brakes, laden')
  assert.ok(fig.stop80Empty <= TARGETS.stop80, `80 to 0 km/h empty in ${fig.stop80Empty.toFixed(1)} m`)
  assert.ok(fig.brakeCapacityLaden > 0.75, 'the brakes can lock a laden truck\'s wheels')
  assert.ok(fig.ebStage2Laden >= TARGETS.engineBrakeLaden, 'stage 2 holds laden at 60 km/h on 8 %')
  assert.ok(fig.ebStage0Empty >= TARGETS.engineBrakeEmpty, 'stage 0 holds empty at 60 km/h on 6 %')
  within(fig.ebRpm60, [2150, 2300], 'rpm at 60 km/h in gear 14')
})

test('section 4 targets, by hand: tilt, turning, angles, steering', () => {
  assert.ok(fig.tiltEst >= TARGETS.tiltDeg, `tilt table ${fig.tiltEst.toFixed(1)}°`)
  within(fig.turningWall, TARGETS.turningCircle, 'turning circle wall to wall, m')
  assert.ok(Math.abs(fig.inner2 - STEERING.innerLock[1]) < 0.05, 'axle 2\'s inside lock is Ackermann about the bogie')
  assert.ok(Math.abs(fig.steerTurns - STEERING.turnsLockToLock) < 0.05, `${fig.steerTurns.toFixed(2)} turns lock to lock`)
  within(fig.approach, [28, 32], 'approach angle, degrees')
  within(fig.departure, [38, 42], 'departure angle, degrees')
})

test('every mode is slow enough for the 1 kHz body step', () => {
  // ω·h under 0.1 at 1 kHz (TRUCK.md risk: heavy, stiff axles).
  assert.ok((2 * Math.PI * fig.axleHzMax) / 1000 < 0.1, `fastest axle mode ${fig.axleHzMax.toFixed(1)} Hz`)
  assert.ok(fig.bodyHzEmpty < 3, `body ${fig.bodyHzEmpty.toFixed(2)} Hz`)
})

test('the air system: a full application costs about half a bar; the warning comes after several', () => {
  within(fig.dropFirstApp, [0.3, 0.8], 'bar per full application')
  within(fig.appsToWarning, [6, 14], 'full applications to the low air warning')
  within(fig.fillReleaseIdle / 60, [3, 10], 'minutes at idle until the spring brakes release')
})
