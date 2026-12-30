/**
 * A physics worker that has fallen behind (carLink.ts, packages/drive frameDebt.ts): frames stop piling up in front of it, their time
 * goes along with later ones, and no command or switch is lost or done twice. While it keeps up, on any screen, every frame is
 * sent as it always was.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mock, test } from 'node:test'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { FrameDebt } from '@openteardown/drive/sim/frameDebt.ts'
import { CarLink } from '../src/sim/carLink.ts'
import { INPUTS } from '../src/sim/carProtocol.ts'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { HerePort } from './helpers/herePort.ts'

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] =
  JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)

/** The clock both sides read, ms. */
let clock = 0
mock.method(performance, 'now', () => clock)

async function open() {
  const port = new HerePort(flatGround(0))
  const link = await CarLink.open(port, geometry, { x: 0, y: 0, heading: 0, load: 'driver', bugs: false })
  port.prompt = false
  return { port, link }
}

/** Runs `n` frames of `ms`; `late(k)` says how long the worker takes to answer frame k, ms. */
function frames({ port, link }: Awaited<ReturnType<typeof open>>, n: number, ms: number, late: (k: number) => number, each?: (k: number) => void) {
  const due: number[] = []
  let most = 0
  for (let k = 0; k < n; k++) {
    clock += ms
    while (due.length && due[0] <= clock) {
      due.shift()
      port.answer(1)
    }
    each?.(k)
    const before = port.sent.length
    link.update(ms / 1000)
    // One worker: an answer comes after the one before it.
    if (port.sent.length > before) due.push(Math.max(clock + late(k), due.at(-1) ?? 0))
    most = Math.max(most, port.waiting.length)
  }
  return most
}
const time = (port: HerePort, from = 0) => port.sent.slice(from).reduce((s, m) => s + m.head[INPUTS.dt], 0)

test('a worker that keeps up is sent every frame, its time untouched, at 60, 120 and 144 frames a second', async () => {
  for (const [hz, late] of [[60, 5], [60, 30], [120, 20], [144, 20], [144, 40]]) {
    const o = await open()
    frames(o, 400, 1000 / hz, () => late)
    assert.equal(o.port.sent.length, 400, `${hz} Hz, answers after ${late} ms`)
    for (const m of o.port.sent) assert.ok(Object.is(m.head[INPUTS.dt], 1000 / hz / 1000), `${hz} Hz: ${m.head[INPUTS.dt]}`)
  }
})

test('a worker that stops for a tenth of a second: three frames wait at most, and all of the time is driven', async () => {
  const o = await open()
  const most = frames(o, 200, 1000 / 60, (k) => (k === 50 ? 110 : 5))
  assert.ok(most <= 3, `${most} frames waited`)
  assert.ok(o.port.sent.length < 200, 'some frames were held back')
  assert.ok(Math.abs(time(o.port) - 200 / 60) < 1e-9, `${time(o.port)} s of ${200 / 60}`)
  // As much again at most: no long frame, and so no jump.
  for (const m of o.port.sent) assert.ok(m.head[INPUTS.dt] <= 2 / 60 + 1e-12)
  o.port.answer()
  // The simulation runs whole steps of a millisecond and keeps the rest for the next frame.
  assert.ok(Math.abs(o.port.core!.sim.time - 200 / 60) < 1.01e-3, `the car drove ${o.port.core!.sim.time} s`)
})

test('a worker too slow for real time: the frames do not pile up, and the car drives in slow motion', async () => {
  const o = await open()
  const most = frames(o, 600, 1000 / 60, () => 0)
  assert.ok(most <= 1)
  const p = await open()
  // 25 ms of work for each 60th of a second simulated.
  let free = clock
  const due: number[] = [], went: number[] = []
  let waited = 0
  for (let k = 0; k < 600; k++) {
    clock += 1000 / 60
    while (due.length && due[0] <= clock) {
      due.shift()
      if (k > 60) waited = Math.max(waited, clock - went[0])
      went.shift()
      p.port.answer(1)
    }
    const n = p.port.sent.length
    p.link.update(1 / 60)
    if (p.port.sent.length > n) {
      free = Math.max(free, clock) + p.port.sent.at(-1)!.head[INPUTS.dt] * 1500
      due.push(free)
      went.push(clock)
    }
  }
  assert.ok(p.port.waiting.length <= 3, `${p.port.waiting.length} frames wait at the end`)
  assert.ok(waited < 200, `an answer took ${waited.toFixed(0)} ms at most`)
  const share = time(p.port) / 10
  assert.ok(share > 0.6 && share < 0.72, `${(share * 100).toFixed(0)} % of real time`)
})

test('behind, a gear, the key, a switch and slow motion go at once, in order and once', async () => {
  const o = await open()
  const { port, link } = o
  frames(o, 20, 1000 / 60, () => 5)
  port.answer()
  link.inputs.clutch = 1
  const from = port.sent.length
  // The worker stands still from here on.
  frames(o, 30, 1000 / 60, () => 1e9, (k) => {
    if (k === 10) link.ignition()
    if (k === 12) link.selectGear(1)
    if (k === 14) link.inputs.abs = false
    if (k === 16) link.timeScale = 0.25
    if (k === 18) link.paused = true
  })
  const after = port.sent.slice(from)
  const cmds = after.flatMap((m) => m.cmds ?? [])
  assert.deepEqual(cmds, [{ c: 'ignition' }, { c: 'gear', gear: 1 }])
  // Three frames, then one for each press.
  assert.equal(after.length, 3 + 5)
  assert.deepEqual(after.slice(3).map((m) => [m.head[INPUTS.abs], m.head[INPUTS.timeScale], m.head[INPUTS.paused]]),
    [[1, 1, 0], [1, 1, 0], [0, 1, 0], [0, 0.25, 0], [0, 0.25, 1]])
  port.answer()
  assert.equal(port.core!.done, 2)
  assert.equal(port.core!.sim.drivetrain.gear, 1)
  // Paused: nothing is owed for the time that stood still.
  const paused = port.sent.length
  frames(o, 30, 1000 / 60, (k) => (k === 2 ? 200 : 5))
  assert.ok(port.sent.slice(paused).every((m) => m.head[INPUTS.dt] === 1000 / 60 / 1000))
})

test('put somewhere new while behind: the time from the old place is not driven at the new one', async () => {
  const o = await open()
  frames(o, 20, 1000 / 60, () => 5)
  frames(o, 8, 1000 / 60, () => 1e9)
  o.link.reset(10, 20, 1)
  const from = o.port.sent.length
  frames(o, 1, 1000 / 60, () => 1e9)
  o.port.answer()
  frames(o, 60, 1000 / 60, () => 0)
  assert.equal(o.port.sent[from].cmds?.length, 1)
  for (const m of o.port.sent.slice(from)) assert.equal(m.head[INPUTS.dt], 1000 / 60 / 1000)
})

test('a worker gone quiet is noticed in 3 s of frames; a page that stood still itself does not take its worker for dead', async () => {
  const o = await open()
  frames(o, 60, 1000 / 60, () => 5)
  o.port.answer()
  // Put away for ten minutes with frames under way, or busy for four seconds: the first frames after it come before the answers.
  for (const gap of [600_000, 4000]) {
    frames(o, 2, 1000 / 60, () => 1e9)
    clock += gap
    frames(o, 3, 1000 / 60, () => 1e9)
    assert.ok(o.link.quietMs < 300, `${o.link.quietMs} ms after ${gap}`)
    o.port.answer()
    assert.equal(o.link.quietMs, 0)
  }
  // Dead.
  frames(o, 170, 1000 / 60, () => 1e9)
  assert.ok(o.link.quietMs < 3000)
  frames(o, 15, 1000 / 60, () => 1e9)
  assert.ok(o.link.quietMs > 3000)
})

test('the time owed: kept up to its limit, given back with what each frame has itself', () => {
  const d = new FrameDebt(100)
  assert.equal(d.along(17, 17), 0)
  d.keep(17)
  d.keep(17)
  assert.equal(d.along(17, 17), 17)
  assert.equal(d.along(17, 17), 17)
  assert.equal(d.along(17, 17), 0)
  for (let k = 0; k < 20; k++) d.keep(17)
  assert.equal(d.owed, 100)
  assert.equal(d.along(80, 80), 20, 'never more than a frame may run')
  assert.equal(d.along(100, 100), 0)
  d.clear()
  assert.equal(d.along(17, 17), 0)
})

test('the time owed is given back only as far as the worker can run it before the next frame', () => {
  const after = (cost: number, ms = 16.7) => {
    const d = new FrameDebt(100, true)
    for (let k = 0; k < 40; k++) d.took(17, 17 * cost)
    for (let k = 0; k < 20; k++) d.keep(17)
    return d.along(17, ms)
  }
  assert.deepEqual([0.2, 0.4].map((c) => after(c)), [17, 17], 'as much again as the frame has itself')
  assert.equal(after(0.6), 6, 'what fits in 0.85 of the time, in whole steps')
  assert.deepEqual([0.9, 1.6, 4].map((c) => after(c)), [0, 0, 0], 'nothing for one that is busy all the time')
  // One frame that something held up does not stop it for long.
  const d = new FrameDebt(100, true)
  for (let k = 0; k < 40; k++) d.took(17, 17 * 0.25)
  d.took(17, 100)
  d.keep(100)
  assert.equal(d.along(17, 16.7), 0)
  for (let k = 0; k < 8; k++) d.took(17, 17 * 0.25)
  assert.equal(d.along(17, 16.7), 17)
})
