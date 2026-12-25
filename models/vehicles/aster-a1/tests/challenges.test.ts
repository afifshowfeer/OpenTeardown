import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { boardText, Challenges, crossing, type ChallengeFrame, type ChallengeResult, type ChallengeRule } from '../src/sim/challenges.ts'
import type { TestDriveEvent } from '../src/sim/testDrive.ts'
import type { Gear } from '../src/sim/drivetrain.ts'
import type { Feature } from '@openteardown/drive/world/terrainTypes.ts'

// Synthetic frames: a car-frame origin moved along straight legs at a set speed, 60 frames a second, with hooks that
// set what each rule watches (loads, temperatures, events). The challenge features are the export's (gates build of
// 2026-12-15) where the geometry matters, simplified elsewhere.

const board = { centre: [0, 0, 0], normal: [1, 0], width: 2, height: 1.2 }
const ch = (zone: number, name: string, rule: ChallengeRule, params: object, start: number[][], finish: number[][], extra: object = {}): Feature => ({
  kind: 'challenge', zone, name, title: name, rule, params, road: null,
  start: { a: start[0], b: start[1] }, finish: { a: finish[0], b: finish[1] }, area: null, board, ...extra,
})
const circle = Array.from({ length: 48 }, (_, i) => [300 + 45 * Math.cos((i * Math.PI) / 24), -285 + 45 * Math.sin((i * Math.PI) / 24)])

const FEATURES: Feature[] = [
  ch(1, 'yard', 'hill_start', { max_rollback_m: 0.2 }, [[34.5, -71.8, 10], [34.5, -76.2, 10]], [[60.5, -71.8, 13], [60.5, -76.2, 13]]),
  ch(2, 'skid_pad', 'hold_circle', { speed_kmh: 40, circle_radius_m: 40 }, [[336, -285, 6], [344, -285, 6]], [[336, -285, 6], [344, -285, 6]], { area: circle }),
  ch(3, 'potholes', 'no_bump_stop', { timed: true, max_bump_stop_hits: 0 }, [[1000, 3, 0], [1000, -3, 0]], [[1200, 3, 0], [1200, -3, 0]]),
  ch(4, 'rock_garden', 'rock_crossing', { max_drive_loss_s: 2, no_grounding: true, max_time_s: 150 }, [[2000, 3, 0], [2000, -3, 0]], [[2100, 3, 0], [2100, -3, 0]]),
  ch(5, 'hill_climb', 'hill_climb', { max_coolant_c: 105, no_stall: true }, [[3000, 3, 0], [3000, -3, 0]], [[3300, 3, 0], [3300, -3, 0]]),
  // Northwards: a = west end, so forward is north.
  { ...ch(6, 'switchbacks', 'switchbacks', { no_kerb: true, both_ways: true }, [[-3, 5000, 0], [3, 5000, 0]], [[-3, 5100, 0], [3, 5100, 0]]), road: 'switchbacks' },
  { kind: 'kerb', road: 'switchbacks', side: 'right', height: 0.12, width: 0.3, points: [[2.5, 5040, 0], [2.5, 5060, 0]] },
  { kind: 'kerb', road: 'elsewhere', side: 'right', height: 0.12, width: 0.3, points: [[0, 5070, 0], [0, 5075, 0]] },
  ch(7, 'ridge_descent', 'descent', { max_front_disc_c: 150 }, [[4000, 3, 0], [4000, -3, 0]], [[4300, 3, 0], [4300, -3, 0]]),
  ch(8, 'forest', 'target_time', { target_s: 10 }, [[6000, 3, 0], [6000, -3, 0]], [[6100, 3, 0], [6100, -3, 0]]),
  // Town: the export's start line, bumps and stop lines.
  ch(9, 'town', 'town', { max_bump_kmh: 20, stop_kmh: 1, bumps: 6 }, [[-433.9, -290, 5.7], [-446.1, -290, 5.7]], [[-433.9, -290, 5.7], [-446.1, -290, 5.7]],
    { area: [[-446.6, -396.6], [-313.4, -396.6], [-313.4, -263.4], [-446.6, -263.4]] }),
  ...[['town_north', 33, -407, 'NS'], ['town_north', 87, -353, 'NS'], ['town_south', 35, -405, 'SS'], ['town_south', 85, -355, 'SS']].map(([road, s, x, k]) => ({
    kind: 'speed_bump', zone: 9, road, s, crest: k === 'NS' ? [[x, -273.5, 6], [x, -266.5, 6]] : [[x, -393.5, 5], [x, -386.5, 5]] })),
  { kind: 'speed_bump', zone: 9, road: 'town_west', s: 60, crest: [[-443.5, -330, 5.4], [-436.5, -330, 5.4]] },
  { kind: 'speed_bump', zone: 9, road: 'town_east', s: 30, crest: [[-323.5, -300, 5.8], [-316.5, -300, 5.8]] },
  { kind: 'speed_table', zone: 9, road: 'town_east', s: 80, crest: [[-323.5, -350, 5.2], [-316.5, -350, 5.2]] },
  ...([
    ['town_NW', 'town_north', [-431, -269.88], [-431, -266.62]], ['town_NW', 'town_west', [-439.88, -279], [-436.62, -279]],
    ['town_NE', 'town_north', [-329, -270.12], [-329, -273.38]], ['town_NE', 'town_east', [-319.88, -279], [-316.62, -279]],
    ['town_SW', 'town_south', [-431, -389.88], [-431, -386.62]], ['town_SW', 'town_west', [-440.12, -381], [-443.38, -381]],
    ['town_SE', 'town_east', [-320.12, -381], [-323.38, -381]], ['town_SE', 'town_south', [-329, -390.12], [-329, -393.38]],
  ] as [string, string, number[], number[]][]).map(([junction, road, a, b]) => ({ kind: 'stop_line', zone: 9, junction, road, a, b })),
  ch(10, 'straight', 'gear_top_speeds', { either_way: true }, [[-400, -474.5, 4], [-400, -485.5, 4]], [[400, -474.5, 4], [400, -485.5, 4]]),
]

interface Frame extends ChallengeFrame { position: Float64Array; travel: Float64Array; wheelSpeed: Float64Array; load: Float64Array; brakeTemp: Float64Array; underbody: Float64Array; events: TestDriveEvent[] }

function newFrame(): Frame {
  return {
    time: 0, position: new Float64Array(3), heading: 0, speed: 0, speedKmh: 0, roll: 0,
    travel: new Float64Array(4), wheelSpeed: new Float64Array(4), load: new Float64Array([3500, 3500, 2100, 2100]),
    brakeTemp: new Float64Array(4).fill(20), underbody: new Float64Array(6), rpm: 2000, gear: 2 as Gear, engine: 'running',
    clutch: 'engaged', coolant: 90, events: [],
  }
}

type Hook = (fr: Frame, d: number) => void

/** A driver of synthetic frames: legs in straight lines, holds, and the results that came out. */
class Script {
  readonly fr = newFrame()
  readonly results: ChallengeResult[] = []
  readonly c = new Challenges(FEATURES)
  dist = 0
  hook: Hook = () => {}
  constructor(x: number, y: number, heading: number) {
    this.fr.position[0] = x
    this.fr.position[1] = y
    this.fr.heading = heading
    this.tick()
  }
  private tick() {
    this.hook(this.fr, this.dist)
    for (const r of this.c.update(this.fr)) this.results.push(r)
    this.fr.events = []
    this.fr.time += 1 / 60
  }
  /** Straight to (x, y) at `kmh` (negative: reversing, the heading kept); `kmhAt` overrides the speed by place. */
  go(x: number, y: number, kmh: number, kmhAt?: (x: number, y: number) => number) {
    const fr = this.fr
    const x0 = fr.position[0], y0 = fr.position[1]
    const len = Math.hypot(x - x0, y - y0)
    if (kmh > 0) fr.heading = Math.atan2(y - y0, x - x0)
    let d = 0
    while (d < len) {
      const v = (kmhAt ? kmhAt(fr.position[0], fr.position[1]) : Math.abs(kmh)) / 3.6
      d = Math.min(len, d + v / 60)
      fr.position[0] = x0 + ((x - x0) * d) / len
      fr.position[1] = y0 + ((y - y0) * d) / len
      fr.speed = Math.sign(kmh) * v
      fr.speedKmh = fr.speed * 3.6
      fr.wheelSpeed.fill(Math.abs(fr.speed) / 0.31)
      this.dist += v / 60
      this.tick()
    }
    return this
  }
  hold(seconds: number) {
    this.fr.speed = this.fr.speedKmh = 0
    this.fr.wheelSpeed.fill(0)
    for (let t = 0; t < seconds; t += 1 / 60) this.tick()
    return this
  }
  /** Along a circle about (cx, cy) from angle a0 to a1 (radians, anticlockwise when a1 > a0). */
  arc(cx: number, cy: number, r: number, a0: number, a1: number, kmh: (a: number) => number) {
    const fr = this.fr
    let a = a0
    while (a < a1) {
      const v = kmh(a) / 3.6
      a += v / 60 / r
      fr.position[0] = cx + r * Math.cos(a)
      fr.position[1] = cy + r * Math.sin(a)
      fr.heading = a + Math.PI / 2
      fr.speed = v
      fr.speedKmh = v * 3.6
      this.tick()
    }
    return this
  }
  only(): ChallengeResult {
    assert.equal(this.results.length, 1, `results: ${this.results.map((r) => `${r.name} ${r.passed} ${r.reason}`).join(' | ')}`)
    return this.results[0]
  }
}

const figure = (r: ChallengeResult, label: string) => r.figures.find((f) => f.label === label)?.value

test('crossing(): a line is crossed forwards with a on the left, backwards the other way, and not beside it', () => {
  const L = { ax: 0, ay: 1, bx: 0, by: -1 } // forward is +X
  assert.equal(crossing(L, -1, 0, 1, 0), 1)
  assert.equal(crossing(L, 1, 0, -1, 0), -1)
  assert.equal(crossing(L, -1, 2, 1, 2), 0)
  assert.equal(crossing(L, -1, 0, -0.5, 0), 0)
})

test('board text: every zone has a title and 2-4 short lines with its rule', () => {
  for (let z = 1; z <= 10; z++) {
    const b = boardText(z)
    assert.ok(b.title.length > 0)
    assert.ok(b.lines.length >= 2 && b.lines.length <= 4, `zone ${z}: ${b.lines.length} lines`)
    for (const l of b.lines) assert.ok(l.length <= 72, `zone ${z}: "${l}" is ${l.length} characters`)
  }
  assert.match(boardText(8, { target_s: 95 }).lines.join(' '), /95 s/)
})

test('yard hill start: stopping on the ramp and pulling away passes; rolling back 50 cm or not stopping fails', () => {
  const ok = new Script(30, -74, 0).go(45, -74, 10).hold(2).go(44.9, -74, -1).hold(1).go(65, -74, 10).only()
  assert.ok(ok.passed, ok.reason)
  assert.equal(ok.link, 'drive')
  assert.equal(figure(ok, 'Roll-back'), 10)
  const back = new Script(30, -74, 0).go(45, -74, 10).hold(2).go(44.5, -74, -2).hold(1).go(65, -74, 10).only()
  assert.ok(!back.passed && /rolled back 50 cm/.test(back.reason), back.reason)
  const straight = new Script(30, -74, 0).go(65, -74, 10).only()
  assert.ok(!straight.passed && /stop on the ramp/.test(straight.reason), straight.reason)
  // Driving down the ramp the wrong way starts nothing.
  assert.equal(new Script(65, -74, Math.PI).go(30, -74, 10).results.length, 0)
})

test('skid pad: a lap at 40 km/h passes with roll and loads on the card; slowing to 30 fails; leaving the pad fails', () => {
  const lap = (kmh: (a: number) => number, r = 40) => {
    const s = new Script(300 + r * Math.cos(-0.4), -285 + r * Math.sin(-0.4), -0.4 + Math.PI / 2)
    s.hook = (fr) => { fr.roll = -0.06; fr.load.set([2600, 4300, 1500, 2700]) }
    return s.arc(300, -285, r, -0.4, 2 * Math.PI + 0.3, kmh).only()
  }
  const ok = lap(() => 40)
  assert.ok(ok.passed, ok.reason)
  assert.equal(ok.link, 'suspension')
  assert.equal(figure(ok, 'Roll angle'), 3.4)
  assert.equal(figure(ok, 'Load FR'), 4300)
  assert.match(ok.reason, /right tyres/)
  const slow = lap((a) => (a > 2 && a < 3 ? 30 : 40))
  assert.ok(!slow.passed && /fell to 30/.test(slow.reason), slow.reason)
  const wide = lap(() => 40, 41)
  assert.ok(wide.passed)
  const s = new Script(340, -295, Math.PI / 2).go(340, -280, 40).go(350, -260, 40)
  assert.ok(!s.only().passed && /left the pad/.test(s.only().reason))
})

test('pothole lane: a clean run passes with its time; a bump stop hit fails naming the corner and speed', () => {
  const ok = new Script(990, 0, 0).go(1210, 0, 36).only()
  assert.ok(ok.passed, ok.reason)
  assert.ok(Math.abs(ok.time - 20) < 0.2, `${ok.time} s`)
  const s = new Script(990, 0, 0)
  s.hook = (fr, d) => { if (Math.abs(d - 100) < 0.3) { fr.events.push({ kind: 'bumpStop', index: 1, time: fr.time, speedKmh: 38, value: 0 }); fr.travel[1] = 0.06 } }
  const hit = s.go(1210, 0, 36).only()
  assert.ok(!hit.passed && /front right at 38 km\/h/.test(hit.reason), hit.reason)
  assert.equal(figure(hit, 'Most travel FR'), 60)
})

test('rock garden: crossing passes; spinning a wheel 3 s while stopped, grounding the sump, or taking over the limit fails', () => {
  const ok = new Script(1990, 0, 0).go(2050, 0, 6).hold(1.5).go(2110, 0, 6).only()
  assert.ok(ok.passed, ok.reason)
  const s = new Script(1990, 0, 0).go(2050, 0, 6)
  s.hook = (fr) => { fr.wheelSpeed[0] = 15 }
  s.hold(3)
  const spun = s.only()
  assert.ok(!spun.passed && /Drive lost/.test(spun.reason), spun.reason)
  assert.ok(Number(figure(spun, 'Longest drive loss')) >= 2)
  const g = new Script(1990, 0, 0)
  g.hook = (fr, d) => { fr.underbody[0] = d > 50 && d < 51 ? 800 : 0 }
  const grounded = g.go(2110, 0, 6).only()
  assert.ok(!grounded.passed && /sump touched/.test(grounded.reason), grounded.reason)
  const slow = new Script(1990, 0, 0).go(2050, 0, 6).hold(150).go(2110, 0, 6).only()
  assert.ok(!slow.passed && /150 s limit/.test(slow.reason), slow.reason)
  assert.equal(figure(ok, 'Limit'), 150)
})

test('hill climb: the summit at 98 °C passes; the coolant past 105 °C or a stall fails', () => {
  const run = (hook: Hook) => { const s = new Script(2990, 0, 0); s.hook = hook; return s.go(3310, 0, 30).only() }
  const ok = run((fr, d) => {
    fr.coolant = 85 + d / 25
    if (Math.abs(d - 100) < 0.2) fr.events.push({ kind: 'thermostat', index: -1, time: 0, speedKmh: 30, value: 89 })
  })
  assert.ok(ok.passed, ok.reason)
  assert.equal(ok.link, 'cooling')
  assert.match(ok.reason, /thermostat opened 9\d m up/)
  const hot = run((fr, d) => { fr.coolant = 90 + d / 15 })
  assert.ok(!hot.passed && /coolant reached 10[56]/.test(hot.reason), hot.reason)
  const stall = run((fr, d) => { if (d > 150) { fr.engine = 'off'; fr.rpm = 0 } })
  assert.ok(!stall.passed && /stopped 14\d m up/.test(stall.reason), stall.reason)
})

test('switchbacks: down and back up clear of the kerbs passes; a tyre on a kerb fails; a run only one way does not finish', () => {
  const ok = new Script(-1, 4990, Math.PI / 2).go(-1, 5110, 20).go(-1, 4990, 20).only()
  assert.ok(ok.passed, ok.reason)
  assert.equal(ok.link, 'steer')
  assert.ok(Math.abs(Number(figure(ok, 'Down')) - 18) < 0.3)
  // Hugging the right edge: the right tyres run along the kerb at x 2.5.
  const kerb = new Script(1.9, 4990, Math.PI / 2).go(1.9, 5110, 20).only()
  assert.ok(!kerb.passed && /right tyre hit a kerb/.test(kerb.reason), kerb.reason)
  // A kerb on another road (x 0, y 5070-5075) does not count; one way only leaves the run going.
  const one = new Script(-0.5, 4990, Math.PI / 2).go(-0.5, 5110, 20)
  assert.equal(one.results.length, 0)
  assert.equal(one.c.status()?.zone, 6)
  // Starting from the bottom: up, then back down.
  const up = new Script(-1, 5110, -Math.PI / 2).go(-1, 4990, 20).go(-1, 5110, 20).only()
  assert.ok(up.passed, up.reason)
})

test('ridge descent: discs at most 120 °C pass with a trace; 170 °C fails', () => {
  const run = (peak: number) => { const s = new Script(3990, 0, 0); s.hook = (fr, d) => { fr.brakeTemp.fill(20 + (peak - 20) * Math.min(1, d / 250)) }; return s.go(4310, 0, 60).only() }
  const ok = run(120)
  assert.ok(ok.passed, ok.reason)
  assert.equal(ok.link, 'brake')
  const trace = ok.series.find((s) => s.name === 'Front disc temperature')!
  assert.ok(trace.points.length > 15, 'a sample a second')
  assert.ok(trace.points.at(-1)![1] > 110)
  const hot = run(170)
  assert.ok(!hot.passed && /discs reached 15\d/.test(hot.reason), hot.reason)
})

test('forest: under the target time passes, over it fails', () => {
  const ok = new Script(5990, 0, 0).go(6110, 0, 50).only()
  assert.ok(ok.passed, ok.reason)
  const slow = new Script(5990, 0, 0).go(6110, 0, 20).only()
  assert.ok(!slow.passed && /over the 10 s target/.test(slow.reason), slow.reason)
})

/** Round the town block anticlockwise from the start line, keeping right, stopping at each junction's line. */
function townLap(bumpKmh: number, stopAt = [true, true, true, true]) {
  const bumps = [[-441.75, -330], [-405, -391.75], [-355, -391.75], [-318.25, -350], [-318.25, -300], [-353, -268.25], [-407, -268.25]]
  const kmhAt = (x: number, y: number) => (bumps.some(([bx, by]) => Math.hypot(x - bx, y - by) < 6) ? bumpKmh : 30)
  const s = new Script(-441.75, -280, -Math.PI / 2)
  const stop = (i: number) => { if (stopAt[i]) s.hold(1) }
  s.go(-441.75, -379, 30, kmhAt); stop(0)
  s.go(-441.75, -391.75, 10).go(-331, -391.75, 30, kmhAt); stop(1)
  s.go(-318.25, -391.75, 10).go(-318.25, -281, 30, kmhAt); stop(2)
  s.go(-318.25, -268.25, 10).go(-429, -268.25, 30, kmhAt); stop(3)
  s.go(-441.75, -268.25, 10).go(-441.75, -300, 30, kmhAt)
  return s.only()
}

test('town: a lap with every bump at 15 km/h and a stop at each line passes; a bump at 30 or a missed stop fails', () => {
  const ok = townLap(15)
  assert.ok(ok.passed, ok.reason)
  assert.equal(figure(ok, 'Bumps crossed'), 6)
  assert.equal(figure(ok, 'Stop lines'), '4 stopped of 4')
  const fast = townLap(30)
  assert.ok(!fast.passed && /speed bump on town_west 60 m at 30 km\/h/.test(fast.reason), fast.reason)
  const ran = townLap(15, [true, false, true, true])
  assert.ok(!ran.passed && /stop line at town_SE/.test(ran.reason), ran.reason)
})

test('long straight: top speed per gear with the gear chart, either way; one gear only fails', () => {
  const run = (x0: number, x1: number, gears: number[]) => {
    const s = new Script(x0, -480, x1 > x0 ? 0 : Math.PI)
    s.hook = (fr) => {
      const kmh = Math.abs(fr.speedKmh)
      const g = gears.find((g) => kmh < [0, 50, 90, 140, 999][g]) ?? gears.at(-1)!
      fr.gear = g as Gear
      fr.rpm = (kmh / 3.6 / 0.31) * [0, 3.42, 1.95, 1.28, 0.95][g] * 4.06 * 9.549
    }
    let v = 30
    return s.go(x1, -480, 30, () => (v = Math.min(170, v + 0.12))).only()
  }
  const east = run(-450, 450, [1, 2, 3, 4])
  assert.ok(east.passed, east.reason)
  assert.equal(east.link, 'drive')
  assert.match(String(figure(east, 'Gear 1')), /^(49\.\d|50) km\/h at 59\d\d rpm$/)
  assert.ok(east.series.some((s) => s.name.startsWith('Gear 5 (') && s.kind === 'line'))
  assert.ok(east.series.find((s) => s.name === 'Gear 3, measured')!.points.length > 10)
  const west = run(450, -450, [1, 2, 3, 4])
  assert.ok(west.passed, west.reason)
  const one = run(-450, 450, [1])
  assert.ok(!one.passed && /Only 1 gear/.test(one.reason), one.reason)
})

test('long straight: speeds are recorded from the road\'s start, so first gear used up before the gantry shows; 2 gears fail', () => {
  // First gear only on the lead-in (x −495 to −400), then second and third between the gantries.
  const run = (x0: number, gearAt: (x: number, kmh: number, y: number) => number, y0 = -480) => {
    const s = new Script(x0, y0, 0)
    s.hook = (fr) => {
      const kmh = Math.abs(fr.speedKmh)
      const g = gearAt(fr.position[0], kmh, fr.position[1])
      fr.gear = g as Gear
      fr.rpm = (kmh / 3.6 / 0.31) * [0, 3.42, 1.95, 1.28, 0.95][g] * 4.06 * 9.549
    }
    let v = 10
    if (y0 !== -480) s.go(-402, -476, 30)
    return s.go(450, -480, 30, () => (v = Math.min(170, v + 0.15))).only()
  }
  const lead = (x: number, kmh: number) => (x < -400 ? 1 : kmh < 90 ? 2 : 3)
  const r = run(-495, lead)
  assert.ok(r.passed, r.reason)
  assert.ok(figure(r, 'Gear 1'), 'first gear, used only before the gantry, is on the card')
  assert.ok(r.series.find((s) => s.name === 'Gear 1, measured')!.points.length > 3)
  // Timing still runs from the gantry: about 800 m.
  assert.ok(Number(figure(r, 'Time between the gantries')) < 30)
  // First gear used only off the road (20 m north of the lead-in, then in to the gantry) is not recorded.
  const off = run(-495, (x, kmh, y) => (y > -472 ? 1 : kmh < 90 ? 2 : 3), -460)
  assert.ok(!off.passed && /Only 2 gears/.test(off.reason), off.reason)
  assert.equal(figure(off, 'Gear 1'), undefined)
})

test('a jump of the car (reset to the yard) ends a run without a result', () => {
  const s = new Script(990, 0, 0).go(1050, 0, 36)
  assert.equal(s.c.status()?.title, 'potholes')
  s.fr.position[0] = 0
  s.go(10, 0, 36)
  assert.equal(s.c.status(), null)
  assert.equal(s.results.length, 0)
})

// The export's own challenge features, when the world build has them (WB_EXPORT points at a trial build).
const EXPORT = process.env.WB_EXPORT ?? fileURLToPath(new URL('../world/export', import.meta.url))
const exportFeatures = (): Feature[] | null => {
  const p = join(EXPORT, 'features.json')
  if (!existsSync(p)) return null
  const f: Feature[] = JSON.parse(readFileSync(p, 'utf8')).features
  return f.some((x) => x.kind === 'challenge') ? f : null
}
const real = exportFeatures()

test('the export: one challenge per zone, each with a known rule, and every start line faces along its road', { skip: real ? false : `no challenge features in ${EXPORT}` }, () => {
  const c = new Challenges(real!)
  assert.deepEqual(c.specs.map((s) => s.zone).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  const roads: { name: string; points: number[][] }[] = JSON.parse(readFileSync(join(EXPORT, 'roads.json'), 'utf8')).roads
  for (const s of c.specs) {
    assert.ok(boardText(s.zone, s.params).lines.length >= 2)
    for (const l of [s.start, s.finish]) {
      if (!l.road || l.s === undefined) continue
      const r = roads.find((r) => r.name === l.road)!
      const i = Math.min(r.points.length - 2, Math.round(l.s))
      const tx = r.points[i + 1][0] - r.points[i][0], ty = r.points[i + 1][1] - r.points[i][1]
      const nx = -(l.b[1] - l.a[1]), ny = l.b[0] - l.a[0]
      assert.ok((tx * nx + ty * ny) / Math.hypot(tx, ty) / Math.hypot(nx, ny) > 0.9, `zone ${s.zone} ${l.name}: forward is along the road`)
    }
  }
})
