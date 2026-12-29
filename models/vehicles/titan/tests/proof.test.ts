/**
 * Phase 12: what the proof added. Anti-stall at Ultra Realistic (assists.ts, TRUCK.md 3.10), and the Real driver on the island
 * (tests/bench/lib/realHand.ts: the pilot steering, the gearbox bench's good driver on the clutch and lever).
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { TARGETS } from '../src/spec.ts'
import { Assist } from '../src/sim/assists.ts'
import { Truck } from '../src/sim/truck.ts'
import { roadLine, driveLine, island } from './bench/islandDrives.ts'
import { RealHand } from './bench/lib/realHand.ts'
import { makeLine } from './bench/lib/pilot.ts'
import { UPHILL } from './bench/lib/truckGround.ts'

const FLAT = flatGround(0)

/** From rest in gear 9 (4 low, lo), the clutch let up in 0.3 s with no accelerator. */
function dump(antiStall: boolean) {
  const t = new Truck()
  t.reset(FLAT, 0, 0, UPHILL, { gear: 9, assist: Assist.ultra })
  const c = t.controls
  c.parkBrake = 0
  c.antiStall = antiStall ? 1 : 0
  c.clutch = 1
  t.run(FLAT, 12, () => { c.clutch = Math.max(0, 1 - t.time / 0.3) })
  return t
}

/** Rolling in gear 5 at 15 km/h, the brake on and the clutch left up until it stops. */
function stopInGear(antiStall: boolean) {
  const t = new Truck()
  t.reset(FLAT, 0, 0, UPHILL, { gear: 5, kmh: 15, assist: Assist.ultra })
  const c = t.controls
  c.parkBrake = 0
  c.antiStall = antiStall ? 1 : 0
  c.clutch = 0
  c.brake = 0.5
  t.run(FLAT, 10, () => {})
  return t
}

test('anti-stall at Ultra Realistic: a clutch dumped in gear 9 from rest stalls without it and slips the truck away with it', () => {
  assert.ok(!dump(false).engine.running, 'stalls with anti-stall off')
  const t = dump(true)
  assert.ok(t.engine.running, 'runs with anti-stall on')
  assert.ok(t.speedKmh > 1, `moving at ${t.speedKmh.toFixed(2)} km/h`)
})

test('anti-stall at Ultra Realistic: braking to a stop in gear with the clutch up stalls without it, and with it the clutch goes down', () => {
  const off = stopInGear(false)
  assert.ok(!off.engine.running, 'stalls with anti-stall off')
  const on = stopInGear(true)
  assert.ok(on.engine.running, 'runs with anti-stall on')
  assert.ok(Math.abs(on.speedKmh) < 0.2, `stopped (${on.speedKmh.toFixed(2)} km/h)`)
  assert.ok(on.drive.clutch > 0.85, `clutch felt ${on.drive.clutch.toFixed(2)}`)
})

test('anti-stall leaves the crawl alone: gear 1 at idle still holds 1.5 to 1.7 km/h', () => {
  const t = new Truck()
  t.reset(FLAT, 0, 0, UPHILL, { gear: 1, assist: Assist.ultra })
  const c = t.controls
  c.parkBrake = 0
  c.antiStall = 1
  const speeds: number[] = []
  t.run(FLAT, 30, () => {
    c.clutch = Math.max(0, 1 - t.time / 3)
    if (t.time > 15) speeds.push(t.speedKmh)
  })
  const mean = speeds.reduce((a, b) => a + b, 0) / speeds.length
  assert.ok(t.engine.running)
  assert.ok(mean >= TARGETS.crawlKmh[0] && mean <= TARGETS.crawlKmh[1], `${mean.toFixed(3)} km/h`)
  assert.ok(t.drive.clutch < 0.01, `clutch fully up (${t.drive.clutch.toFixed(3)})`)
})

test('Ultra Realistic on the island: the slalom road end to end with the good driver\'s double clutches, no stall, nothing refused', () => {
  const T = island()
  let hand: RealHand | null = null
  const r = driveLine(T, 'slalom', roadLine(T, 'slalom'), {
    kmh: 50, level: Assist.ultra, seconds: 120, makeHand: (t, p) => (hand = new RealHand(t, p)),
  })
  const h = hand as unknown as RealHand
  assert.ok(r.done, `${r.metres.toFixed(0)} m`)
  assert.equal(r.stalls, 0)
  assert.ok(h.shifts >= 4, `${h.shifts} shifts`)
  assert.equal(h.refusals, 0)
  assert.ok(r.gears.length >= 4, `gears ${r.gears.join(' ')}`)
})

test('the run-up at Ultra Realistic with good double-clutched shifts: 0 to 60 km/h in 20 to 30 s (section 4), no grind, no stall', () => {
  let hand: RealHand | null = null, t60 = NaN
  const r = driveLine(FLAT, 'run-up', makeLine([[0, -10], [0, 3000]]), {
    kmh: 200, level: Assist.ultra, seconds: 40, startGear: 5,
    makeHand: (t, p) => {
      const h = new RealHand(t, p, { startGear: 5 })
      hand = h
      return { step() { h.step(); if (Number.isNaN(t60) && t.speedKmh >= 60) t60 = t.time } }
    },
  })
  const h = hand as unknown as RealHand
  assert.ok(t60 >= TARGETS.zeroTo60[0] && t60 <= TARGETS.zeroTo60[1], `0 to 60 km/h in ${t60.toFixed(2)} s`)
  assert.equal(h.knocks, 0)
  assert.equal(h.refusals, 0)
  assert.equal(r.stalls, 0)
})
