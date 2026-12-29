/**
 * Phase 2: the 18-speed gearbox on the bench's rolling road (TRUCK.md section 4 "Gear engagement" and "Shift times", and
 * phase 2 step 3's failures). The scripted drivers (tests/bench/drivers.ts) work only the pedals, lever, switch and button.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BALLAST, GEARBOX, MASS } from '../src/spec.ts'
import { GEAR_MESSAGES, GearEvent, MAIN_L, MAIN_R, gearNumber, mainRatio } from '../src/sim/gearbox.ts'
import { selection, slotTarget } from '../src/sim/shifter.ts'
import { Geartrain } from './bench/lib/geartrain.ts'
import { Driver, gapTime, type Move } from './bench/drivers.ts'

const EMPTY = MASS.total

function bench(gear = 0, kmh = 0, mass = EMPTY, air = 8) {
  const rig = new Geartrain({ mass, air })
  rig.start(gear, kmh)
  return { rig, d: new Driver(rig, 0) }
}

/** Collects every event a move causes, and the speed across the teeth at each engagement. */
function watch(rig: Geartrain) {
  const events: number[] = []
  const engagedAt: number[] = []
  const step = rig.step.bind(rig)
  rig.step = (h?: number) => {
    step(h)
    const e = rig.gearbox.event
    if (e !== GearEvent.none) events.push(e)
    if (e === GearEvent.collarIn || e === GearEvent.rangeShifted || e === GearEvent.splitShifted) engagedAt.push(rig.gearbox.engagedAt)
  }
  return { events, engagedAt, has: (e: number) => events.includes(e), count: (e: number) => events.filter((x) => x === e).length }
}

test('gear numbers: lever, range and split give the 18 gears and four reverses of 2.4', () => {
  const seen = new Set<number>()
  for (let g = 1; g <= 18; g++) {
    const s = selection(g)
    assert.equal(gearNumber(s.main, s.range, s.split), g)
    seen.add(g)
  }
  for (let g = -1; g >= -4; g--) {
    const s = selection(g)
    assert.equal(s.main, MAIN_R)
    assert.equal(gearNumber(s.main, s.range, s.split), g)
  }
  assert.equal(seen.size, 18)
  assert.ok(mainRatio(MAIN_R) < 0, 'reverse turns the mainshaft backwards')
})

test('the good driver goes from a standstill through 1 to 18 and back to 1 with no grind, refusal or stuck collar', () => {
  const { rig, d } = bench()
  const w = watch(rig)
  d.run(d.allGears(), 400)
  assert.equal(d.log.length, 35, 'pull-away + 17 up + 17 down')
  for (const l of d.log) {
    assert.ok(l.ok, `${l.kind} ${l.from} → ${l.to} did not end in gear ${l.to}`)
    assert.equal(l.knocks + l.refusals + l.stuck, 0, `${l.kind} ${l.from} → ${l.to}: ${l.knocks} knocks, ${l.refusals} refusals, ${l.stuck} stuck`)
  }
  assert.ok(rig.engine.running, 'no stall')
  assert.equal(rig.gearbox.gear, 1)
  assert.ok(w.engagedAt.length >= 35)
  for (const dlt of w.engagedAt) assert.ok(dlt < GEARBOX.dog.clean, `a collar went in at ${dlt.toFixed(1)} rpm`)
})

test('shift times (good driver, Real): range 0.4 ± 0.1 s; split 0.2 ± 0.05 s; main box with a double clutch 0.95 to 1.8 s', () => {
  const { d } = bench()
  d.run(d.allGears(), 400)
  const ranges = d.log.filter((l) => !Number.isNaN(l.rangeTime))
  assert.equal(ranges.length, 2, 'the range changed once each way')
  for (const l of ranges) assert.ok(Math.abs(l.rangeTime - 0.4) <= 0.1, `range ${l.from} → ${l.to}: ${l.rangeTime.toFixed(2)} s`)
  const splits = d.log.filter((l) => l.kind === 'split')
  assert.equal(splits.length, 18)
  for (const l of splits) assert.ok(Math.abs(l.splitTime - 0.2) <= 0.05, `split ${l.from} → ${l.to}: ${l.splitTime.toFixed(3)} s`)
  const mains = d.log.filter((l) => l.kind === 'double clutch')
  assert.equal(mains.length, 16)
  for (const l of mains) {
    const t = l.end - l.start
    // 0.95, not 1.0, since the published ratios: 7OD to 8D is a step of 1.160 (was 1.169), so its revs have less to fall.
    assert.ok(t >= 0.95 && t <= 1.8, `double clutch ${l.from} → ${l.to}: ${t.toFixed(2)} s`)
  }
})

test('float shifts: no clutch, up and down, clean', () => {
  const { rig, d } = bench(12, 40)
  const w = watch(rig)
  d.run((function* (this: Driver): Move {
    yield* this.accelerate(1, 1500, 20)
    yield* this.float(13)
    yield* this.accelerate(1, 1500, 20)
    yield* this.split(14)
    yield* this.slow(8000, 1050, 30)
    yield* this.float(13, 0)
  }).call(d), 120)
  const floats = d.log.filter((l) => l.kind === 'float')
  assert.equal(floats.length, 2)
  for (const l of floats) assert.ok(l.ok && l.knocks + l.refusals + l.stuck === 0, `float ${l.from} → ${l.to}: ok ${l.ok}, knocks ${l.knocks}`)
  assert.ok(!w.has(GearEvent.knock))
  assert.equal(rig.controls.clutch, 0, 'the clutch was never touched')
})

test('skip shifts: any gear to any gear when the speeds are matched', () => {
  const { rig, d } = bench(9, 20)
  d.run((function* (this: Driver): Move {
    yield* this.accelerate(1, 1800, 20)
    yield* this.doubleClutch(13) // 9 → 13, across the range
    yield* this.accelerate(1, 1700, 30)
    yield* this.doubleClutch(17) // 13 → 17
    yield* this.slow(12000, 1000, 40)
    yield* this.doubleClutch(13, {}, 0) // 17 → 13 down, blipped
  }).call(d), 200)
  for (const l of d.log) assert.ok(l.ok && l.knocks === 0 && l.refusals === 0, `${l.from} → ${l.to}: ok ${l.ok}, knocks ${l.knocks}`)
  assert.equal(rig.gearbox.gear, 13)
})

test('a gear selected with the clutch up at speed is refused, and the lever kicked back to neutral', () => {
  const { rig, d } = bench(0, 40)
  const w = watch(rig)
  d.run((function* (this: Driver): Move {
    yield* this.wait(0.5)
    this.hand(selection(13).main)
    rig.controls.range = 1
    yield* this.wait(1)
  }).call(d), 5)
  assert.ok(w.has(GearEvent.refused))
  assert.equal(rig.gearbox.gear, 0)
  assert.ok(Math.abs(rig.shifter.y) < GEARBOX.lever.engage, `lever at ${rig.shifter.y.toFixed(2)}`)
  assert.ok(GEAR_MESSAGES[GearEvent.refused])
})

test('the clumsy driver: an upshift without waiting for the revs grinds or is refused; a downshift without a blip grinds', () => {
  const a = bench(4, 8)
  const wa = watch(a.rig)
  a.d.run((function* (this: Driver): Move {
    yield* this.accelerate(1, 1800, 10)
    yield* this.doubleClutch(5, { noWait: true })
  }).call(a.d), 30)
  assert.ok(wa.has(GearEvent.knock) || wa.has(GearEvent.refused), 'no wait: grinds or refused')

  const b = bench(15, 50)
  const wb = watch(b.rig)
  b.d.run((function* (this: Driver): Move {
    yield* this.slow(6000, 1100, 30)
    yield* this.doubleClutch(14, { noBlip: true }, 0)
  }).call(b.d), 30)
  assert.ok(wb.has(GearEvent.knock), 'no blip: grinds')
  for (const dlt of wb.engagedAt) assert.ok(dlt < GEARBOX.dog.clean, 'even after grinding, it went in only once the speeds met')
})

test('pulling the lever out under load is held ("stuck in gear"); easing to zero torque lets it out', () => {
  const { rig, d } = bench(12, 26)
  const w = watch(rig)
  d.run((function* (this: Driver): Move {
    rig.controls.throttle = 1
    yield* this.wait(1)
    this.hand(0)
    yield* this.wait(0.5)
  }).call(d), 5)
  assert.ok(w.has(GearEvent.stuck))
  assert.equal(w.count(GearEvent.stuck), 1, 'reported once')
  assert.equal(rig.gearbox.gear, 12, 'still in gear')
  assert.ok(Math.abs(rig.shifter.y) >= GEARBOX.lever.engage, 'the lever held in its slot')
  d.run((function* (this: Driver): Move {
    yield* this.until(() => {
      rig.controls.throttle = this.zeroTorqueThrottle()
      return rig.gearbox.neutral
    }, 2)
  }).call(d), 3)
  assert.ok(rig.gearbox.neutral, 'out at zero torque')
})

test('reverse is refused while rolling; at a standstill (clutch brake) it goes in', () => {
  const { rig, d } = bench(0, 10)
  const w = watch(rig)
  d.run((function* (this: Driver): Move {
    yield* this.pedal('clutch', 1, 0.2)
    this.hand(MAIN_R)
    yield* this.wait(1)
  }).call(d), 3)
  assert.ok(w.has(GearEvent.reverseMoving))
  assert.ok(!rig.gearbox.main.engaged)
  assert.ok(GEAR_MESSAGES[GearEvent.reverseMoving].includes('Stop'))

  const s = bench(0, 0)
  s.d.run(s.d.pullAway(-1, 0.2), 10)
  assert.equal(s.rig.gearbox.gear, -1)
  assert.ok(s.rig.speedKmh < -0.5, `backing at ${s.rig.speedKmh.toFixed(2)} km/h`)
})

test('L is blocked in high range; with the switch down it goes in', () => {
  const { rig, d } = bench(0, 0)
  const w = watch(rig)
  d.run((function* (this: Driver): Move {
    rig.controls.range = 1
    yield* this.wait(0.6)
    yield* this.pedal('clutch', 1, 0.2)
    yield* this.until(() => Math.abs(rig.inputRpm) < 10, 3)
    this.hand(MAIN_L)
    yield* this.wait(0.5)
  }).call(d), 5)
  assert.ok(w.has(GearEvent.lowRangeOnly))
  assert.ok(!rig.gearbox.main.engaged)
  d.run((function* (this: Driver): Move {
    rig.controls.range = 0
    yield* this.until(() => rig.gearbox.main.engaged, 2)
  }).call(d), 3)
  assert.ok(rig.gearbox.main.engaged, 'in once the range is low')
  assert.equal(rig.gearbox.main.gear, MAIN_L)
})

test('a range switch flicked in gear waits for neutral; while it moves the lever is held out (interlock)', () => {
  const { rig, d } = bench(9, 20)
  const w = watch(rig)
  d.run((function* (this: Driver): Move {
    rig.controls.throttle = 0.5
    rig.controls.range = 1
    yield* this.wait(1)
  }).call(d), 2)
  assert.equal(rig.gearbox.range.actual, 0, 'waits in gear')
  assert.ok(!rig.gearbox.range.shifting)
  let interlocked = false
  d.run((function* (this: Driver): Move {
    rig.controls.throttle = 0
    yield* this.pedal('clutch', 0.9, 0.12)
    this.hand(0)
    yield* this.until(() => rig.gearbox.range.shifting, 1)
    // Straight for a gear while the range moves.
    this.hand(selection(11).main)
    yield* this.until(() => {
      if (rig.gearbox.range.shifting && rig.gearbox.main.engaged) interlocked = true
      return !rig.gearbox.range.shifting
    }, 2)
  }).call(d), 4)
  assert.ok(w.has(GearEvent.rangeInterlock), 'the lever was blocked while the range moved')
  assert.ok(!interlocked, 'no main gear while the range moved')
  assert.equal(rig.gearbox.range.actual, 1)
})

test('the splitter under torque waits (and says so); a lift lets it over', () => {
  const { rig, d } = bench(13, 35)
  const w = watch(rig)
  d.run((function* (this: Driver): Move {
    rig.controls.throttle = 1
    yield* this.wait(0.5)
    rig.controls.split = 1
    yield* this.wait(1)
  }).call(d), 3)
  assert.ok(w.has(GearEvent.splitWaiting))
  assert.equal(rig.gearbox.split.actual, 0, 'still lo under torque')
  assert.equal(rig.gearbox.gear, 13)
  rig.controls.split = 0
  d.run(d.split(14), 3)
  assert.equal(rig.gearbox.gear, 14)
})

test('with too little air the range and splitter do not move, and say so', () => {
  const { rig, d } = bench(5, 8, EMPTY, 4)
  const w = watch(rig)
  d.run((function* (this: Driver): Move {
    rig.controls.split = 1
    yield* this.pedal('throttle', 0, 0.1)
    yield* this.wait(0.5)
  }).call(d), 2)
  assert.ok(w.has(GearEvent.airLow))
  assert.equal(rig.gearbox.split.actual, 0)
})

test('the clutch brake stops the input only in neutral, with the pedal floored', () => {
  const { rig, d } = bench(0, 0)
  d.run((function* (this: Driver): Move {
    yield* this.pedal('clutch', 0.9, 0.1)
    yield* this.wait(1)
  }).call(d), 2)
  assert.ok(rig.inputRpm > 400, `90 %: the input spins on at ${rig.inputRpm.toFixed(0)} rpm`)
  d.run((function* (this: Driver): Move {
    yield* this.pedal('clutch', 1, 0.05)
    yield* this.wait(1.5)
  }).call(d), 2)
  assert.ok(Math.abs(rig.inputRpm) < 5, `floored: ${rig.inputRpm.toFixed(1)} rpm`)
})

test('nothing engages because a control said so: random hands, pedals, switch and button never put a collar in outside its window', () => {
  let seed = 12345
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
  for (const [gear, kmh] of [[0, 0], [9, 20], [14, 50], [0, 60]] as const) {
    const { rig, d } = bench(gear, kmh, MASS.total + BALLAST.mass[1])
    const w = watch(rig)
    let lastGear = rig.gearbox.gear
    let changedWithoutCollar = 0
    d.run((function* (this: Driver): Move {
      for (let k = 0; k < 120; k++) {
        const c = rig.controls
        c.leverX = Math.round(rand() * 2 - 1)
        c.leverY = rand() < 0.3 ? 0 : rand() < 0.5 ? 1 : -1
        c.leverForce = rand() < 0.2 ? 0 : 1
        c.clutch = rand() < 0.5 ? rand() : 0
        c.throttle = rand() < 0.5 ? rand() : 0
        c.range = rand() < 0.5 ? 0 : 1
        c.split = rand() < 0.5 ? 0 : 1
        c.brake = rand() < 0.2 ? 20000 : 0
        for (let s = 0; s < 1000; s++) {
          const before = rig.gearbox.gear
          yield
          const now = rig.gearbox.gear
          const e = rig.gearbox.event
          if (now !== before && now !== 0 && e !== GearEvent.collarIn && e !== GearEvent.rangeShifted && e !== GearEvent.splitShifted) changedWithoutCollar++
          lastGear = now
        }
      }
    }).call(d), 60)
    assert.equal(changedWithoutCollar, 0)
    for (const dlt of w.engagedAt) assert.ok(dlt < GEARBOX.dog.clean, `went in at ${dlt.toFixed(1)} rpm across the teeth`)
    assert.ok(w.events.length > 0, 'something happened')
    void lastGear
  }
})

test('every failure has a short message saying what to do', () => {
  for (const e of [GearEvent.knock, GearEvent.refused, GearEvent.stuck, GearEvent.rangeInterlock, GearEvent.lowRangeOnly,
    GearEvent.reverseMoving, GearEvent.splitWaiting, GearEvent.airLow]) {
    const m = GEAR_MESSAGES[e]
    assert.ok(m && m.length < 140, `event ${e}`)
  }
})

test('deterministic: the same drive gives the same buffer to the last digit', () => {
  const run = () => {
    const { rig, d } = bench()
    d.run((function* (this: Driver): Move {
      yield* this.pullAway(3)
      yield* this.accelerate(1, 1600, 20)
      yield* this.split(4)
      yield* this.accelerate(1, 1600, 20)
      yield* this.doubleClutch(5, { noWait: true })
    }).call(d), 60)
    return rig
  }
  const a = run()
  const b = run()
  for (let i = 0; i < a.buffer.length; i++) assert.ok(Object.is(a.buffer[i], b.buffer[i]), `slot ${i} (${a.layout.find(i)?.name})`)
})

test('the lever: across only on the neutral rail, along only in a plane; let go in neutral it centres, in gear it stays', () => {
  const { rig } = bench(0, 0)
  const c = rig.controls
  // Pull diagonally from neutral towards 4/8: it goes across first, then along.
  c.clutch = 1
  for (let k = 0; k < 8000; k++) rig.step() // the clutch brake stops the input first
  c.leverX = 1
  c.leverY = -1
  c.leverForce = 1
  let offRail = false
  for (let k = 0; k < 4000; k++) {
    rig.step()
    const x = rig.shifter.x, y = rig.shifter.y
    if (Math.abs(y) > GEARBOX.lever.rail + 1e-9 && Math.abs(x - Math.round(x)) > 1e-9) offRail = true
  }
  assert.ok(!offRail, 'never between planes away from the rail')
  assert.equal(Math.round(rig.shifter.x), 1)
  assert.ok(rig.gearbox.main.engaged && rig.gearbox.main.gear === 5, 'in 4/8 (stopped: the clutch brake matched it)')
  c.leverForce = 0
  for (let k = 0; k < 4000; k++) rig.step()
  assert.equal(rig.shifter.y, -1, 'the detent holds it in gear')
  const n = bench(0, 0).rig
  n.controls.leverX = -1
  n.controls.leverForce = 1
  for (let k = 0; k < 800; k++) n.step()
  assert.ok(n.shifter.x < -0.9)
  n.controls.leverForce = 0
  for (let k = 0; k < 4000; k++) n.step()
  assert.ok(Math.abs(n.shifter.x) < 1e-9, 'the spring centres it on the 1/5 - 2/6 plane')
  void slotTarget
})

test('the match meter shows the speed across the teeth of the gear the lever heads for', () => {
  const { rig, d } = bench(0, 30)
  d.run((function* (this: Driver): Move {
    yield* this.pedal('clutch', 0.9, 0.1)
    rig.controls.range = 1
    yield* this.wait(0.6)
    this.hand(selection(13).main)
    yield* this.wait(0.03)
  }).call(d), 2)
  assert.equal(rig.shifter.heading, selection(13).main)
  const expect = rig.gearbox.mainDelta(selection(13).main)
  assert.ok(Math.abs(rig.gearbox.match - expect) < 5)
  assert.ok(Math.abs(rig.gearbox.match) > 100, 'far apart: the input coasts at idle, the gear needs more')
  void gapTime
})

test('an up-split with a plain lift (no engine brake) still goes over, waiting for the revs to fall on friction', () => {
  const { rig, d } = bench(3, 6)
  d.run((function* (this: Driver): Move {
    yield* this.accelerate(1, 1500, 10)
    yield* this.split(4, 1, false)
  }).call(d), 20)
  const l = d.log[0]
  assert.ok(l.ok && l.knocks === 0, `3 → 4: ok ${l.ok}`)
  assert.ok(l.splitTime > 0.25 && l.splitTime < 0.6, `in low range the revs take ${l.splitTime.toFixed(2)} s to fall 17 %`)
  assert.equal(rig.gearbox.gear, 4)
})
