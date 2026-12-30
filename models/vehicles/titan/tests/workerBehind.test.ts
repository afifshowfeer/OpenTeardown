/**
 * The truck's physics worker fallen behind (truckLink.ts, packages/drive frameDebt.ts; the car's: aster-a1 workerBehind.test.ts):
 * frames stop piling up in front of it, their steps go along with later ones, no press is missed, and what was recorded
 * meanwhile plays back to the last digit. While it keeps up, on any screen, every frame is sent as it always was.
 */
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { Assist } from '../src/sim/assists.ts'
import { BODY_STEP } from '../src/sim/contracts.ts'
import { Driver, stepsFor } from '../src/sim/driveHand.ts'
import { Recording } from '../src/sim/driveRecord.ts'
import { TruckLink } from '../src/sim/truckLink.ts'
import { HereWorker } from './helpers/hereWorker.ts'

const FLAT = flatGround(0)

/** The clock both sides read, ms. */
let clock = 0
mock.method(performance, 'now', () => clock)

async function open(assist: number) {
  const port = new HereWorker(FLAT)
  const link = await TruckLink.open(port, { ballast: 0, startCold: false })
  port.prompt = false
  link.reset(FLAT, 0, 0, Math.PI / 2, { gear: 0, running: true, parked: false, assist })
  const driver = new Driver(assist)
  driver.takeFrom(link.truck)
  const rec = new Recording(link.truck.buffer.length)
  link.sink = { sounds: null, before: (t) => rec.before(t), after: (t, from, steps, _said, record) => { if (record) rec.add(from, steps, t.controls) } }
  return { port, link, driver, rec, carry: { t: 0 }, due: [] as number[], asked: 0 }
}

/** `n` frames of `ms` as the store runs them; `late(k)` says how long the worker takes to answer frame k, ms. */
function frames(o: Awaited<ReturnType<typeof open>>, n: number, ms: number, late: (k: number) => number, each?: (k: number) => void) {
  const { port, link, driver, due } = o
  let most = 0
  for (let k = 0; k < n; k++) {
    clock += ms
    while (due.length && due[0] <= clock) {
      due.shift()
      port.answer(1)
    }
    each?.(k)
    const steps = Math.min(100, stepsFor(ms / 1000, o.carry))
    o.asked += steps
    driver.write(steps * BODY_STEP, link.truck, link.controls)
    const before = port.sent.length
    link.update(steps)
    // One worker: an answer comes after the one before it.
    if (port.sent.length > before) due.push(Math.max(clock + late(k), due.at(-1) ?? 0))
    most = Math.max(most, port.waiting.length)
  }
  return most
}
const steps = (port: HereWorker, from = 0) => port.sent.slice(from).reduce((s, m) => s + m.steps, 0)

test('a worker that keeps up is sent every frame and its own steps, at 60 and 144 frames a second', async () => {
  for (const [hz, late] of [[60, 5], [60, 30], [144, 20], [144, 40]]) {
    const o = await open(Assist.helped)
    const want: number[] = [], carry = { t: 0 }
    for (let k = 0; k < 200; k++) want.push(stepsFor(1 / hz, carry))
    frames(o, 200, 1000 / hz, () => late)
    assert.deepEqual(o.port.sent.map((m) => m.steps), want, `${hz} Hz, answers after ${late} ms`)
  }
})

test('a worker that stops for a tenth of a second: three frames wait at most, every step is run, and the replay is exact', async () => {
  const o = await open(Assist.automatic)
  o.driver.keys.throttle = true
  // Automatic's selector to drive.
  frames(o, 30, 1000 / 60, () => 5, (k) => { if (k === 2) o.driver.slot(2, o.link.truck) })
  const from = o.port.sent.length
  const most = frames(o, 240, 1000 / 60, (k) => (k === 60 || k === 150 ? 110 : 5))
  assert.ok(most <= 3, `${most} frames waited`)
  assert.ok(o.port.sent.length - from < 240, 'some frames were held back')
  assert.equal(steps(o.port), o.asked, 'every step was sent, once')
  o.port.answer()
  o.link.flush()
  const t = o.link.truck
  assert.ok(t.speedKmh > 5, `it drives: ${t.speedKmh.toFixed(1)} km/h`)
  // Played back from the start of the recording, the page's truck comes to the same state.
  const live = t.snapshot(), span = o.rec.span(t.time)!
  let f = o.rec.seek(t, FLAT, span.start)
  while (f < o.rec.frameCount) f = o.rec.play(t, FLAT, f)
  const again = t.snapshot()
  // But for the step the solids near it were last gathered at (truckWorker.test.ts `solidsAt`).
  const solidsAt = (t.chassis as unknown as { scalars: Float64Array }).scalars.byteOffset / 8 + 2
  for (let i = 0; i < live.length; i++) if (i !== solidsAt && !Object.is(live[i], again[i])) assert.fail(`slot ${i}: ${again[i]} played back, ${live[i]} driven`)
})

test('a worker too slow for real time: slow motion, and the truck moves on the screen as often as the worker can answer', async () => {
  for (const cost of [0.95, 1.05, 1.6, 4]) {
    const o = await open(Assist.helped), { port, link } = o
    port.cost = cost
    let free = clock, seen = 0, asked = 0, run = 0
    link.sink = { sounds: null, before: () => {}, after: (_t, _from, steps) => { seen++; run += steps } }
    for (let k = 0; k < 600; k++) {
      clock += 1000 / 60
      while (o.due.length && o.due[0] <= clock) {
        o.due.shift()
        port.answer(1)
      }
      // The first two seconds are to find out what a step costs.
      if (k === 120) seen = asked = run = 0
      const steps = stepsFor(1 / 60, o.carry)
      asked += steps
      const n = port.sent.length
      link.update(steps)
      if (port.sent.length > n) {
        free = Math.max(free, clock) + port.sent.at(-1)!.steps * cost
        o.due.push(free)
      }
    }
    const times = seen / 8, able = Math.min(60, 1000 / (cost * 1000 / 60))
    assert.ok(times > 0.93 * able, `${cost} ms a step: it moves ${times.toFixed(1)} times a second, the worker can answer ${able.toFixed(1)}`)
    assert.ok(Math.abs(run / asked - Math.min(1, 1 / cost)) < 0.05, `${cost} ms a step: ${(100 * run / asked).toFixed(0)} % of real time`)
    assert.ok(port.waiting.length <= 3)
  }
})

test('behind, every press goes at once: + on Automatic (held for 0.06 s only), the horn, the range switch, the key', async () => {
  const o = await open(Assist.automatic)
  frames(o, 20, 1000 / 60, () => 5)
  o.port.answer()
  o.due.length = 0
  const from = o.port.sent.length
  frames(o, 40, 1000 / 60, () => 1e9, (k) => {
    if (k === 10) o.driver.keys.horn = true
    if (k === 12) o.driver.keys.horn = false
    if (k === 16) o.driver.sw.range = 1
    if (k === 20) o.driver.sw.key = 0
    if (k === 24) o.driver.shift(1, o.link.truck)
  })
  const seen = o.port.sent.slice(from).map((m) => m.controls)
  const turns = (key: 'horn' | 'range' | 'key' | 'autoShift') => seen.map((c) => c[key]).filter((v, i, a) => i === 0 || v !== a[i - 1])
  assert.deepEqual(turns('horn'), [0, 1, 0])
  assert.deepEqual(turns('range'), [0, 1])
  assert.deepEqual(turns('key'), [1, 0])
  assert.deepEqual(turns('autoShift'), [0, 1, 0])
  // The frames under way, and one for each change.
  assert.equal(seen.length, 3 + 6)
})

test('a worker gone quiet is noticed in 3 s of frames; a page that stood still itself does not take its worker for dead', async () => {
  const o = await open(Assist.helped)
  frames(o, 60, 1000 / 60, () => 5)
  o.port.answer()
  frames(o, 2, 1000 / 60, () => 1e9)
  clock += 600_000
  frames(o, 3, 1000 / 60, () => 1e9)
  assert.ok(o.link.quietMs < 300, `${o.link.quietMs} ms after ten minutes put away`)
  o.port.answer()
  assert.equal(o.link.quietMs, 0)
  frames(o, 185, 1000 / 60, () => 1e9)
  assert.ok(o.link.quietMs > 3000)
})

test('put somewhere new while behind: the steps from the old place are not run at the new one', async () => {
  const o = await open(Assist.helped)
  frames(o, 20, 1000 / 60, () => 5)
  frames(o, 8, 1000 / 60, () => 1e9)
  const from = o.port.sent.length
  o.link.reset(FLAT, 50, 60, 0, { gear: 0, running: true, parked: true, assist: Assist.helped })
  o.port.answer()
  o.due.length = 0
  frames(o, 30, 1000 / 60, () => 0)
  assert.equal(o.port.sent[from].cmds?.length, 1)
  for (const m of o.port.sent.slice(from)) assert.ok(m.steps <= 17, `${m.steps} steps`)
})
