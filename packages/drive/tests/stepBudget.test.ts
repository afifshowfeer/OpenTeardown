/**
 * The page's own physics never builds up (stepBudget.ts): with steps that cost more than the time they stand for, a frame runs
 * what fits and lets the rest go; with steps it can afford, nothing is let go.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { StepBudget } from '../src/sim/stepBudget.ts'

/** Frames as a browser makes them: `draw` ms of drawing, then the steps for the time since the last frame, `cost(k)` ms each. */
function run(frames: number, draw: number, cost: (k: number) => number, limited = true) {
  const budget = new StepBudget()
  let clock = 0, last = 0, carry = 0
  budget.clock = limited ? () => clock : null
  const out = { ms: [] as number[], steps: [] as number[], asked: 0, run: 0 }
  for (let k = 0; k < frames; k++) {
    clock += draw
    const dt = Math.min(0.1, (clock - last) / 1000)
    out.ms.push(clock - last)
    last = clock
    carry += dt * 1000
    const wanted = Math.floor(carry)
    carry -= wanted
    const n = budget.allow(wanted, dt)
    clock += n * cost(k)
    budget.ran(n)
    out.asked += wanted
    out.run += n
    out.steps.push(n)
  }
  return out
}
const last = (a: number[], n: number) => a.slice(-n)

test('without a page every step is run (the tests drive the same whatever the computer is doing)', () => {
  const budget = new StepBudget()
  assert.equal(budget.clock, null)
  assert.equal(budget.allow(100, 0.1), 100)
  budget.ran(100)
  assert.equal(budget.allow(17, 1 / 60), 17)
})

test('steps that cost more than they stand for: before, 160 ms a frame; now the frames stay short and the vehicle moves on', () => {
  const before = run(120, 8, () => 1.5, false)
  assert.ok(Math.min(...last(before.ms, 60)) > 150, 'the build-up this is for')
  const now = run(600, 8, () => 1.5)
  assert.ok(Math.max(...last(now.ms, 500)) < 17, `${Math.max(...last(now.ms, 500)).toFixed(1)} ms`)
  assert.ok(Math.min(...now.steps) >= 4)
  const speed = now.run / now.asked
  assert.ok(speed > 0.25 && speed < 0.5, `slow motion at ${speed.toFixed(2)}`)
})

test('steps it can afford are all run, at 144, 60 and 30 frames a second', () => {
  for (const [draw, cost] of [[5, 0.25], [12, 0.25], [25, 0.3], [30, 0.1]]) {
    const r = run(400, draw, () => cost)
    assert.equal(r.run, r.asked, `${draw} ms of drawing, ${cost} ms a step`)
  }
})

test('a touch and away again: slow for as long as it lasts, then real time', () => {
  const r = run(900, 8, (k) => (k >= 300 && k < 600 ? 1.2 : 0.2))
  assert.ok(Math.max(...r.ms) < 45, `the longest frame, as it touches: ${Math.max(...r.ms).toFixed(1)} ms`)
  assert.ok(Math.max(...r.ms.slice(310, 600)) < 18)
  const after = run(900, 8, () => 0.2)
  assert.deepEqual(r.steps.slice(660), after.steps.slice(660))
})

test('one frame that something else held up does not slow the vehicle down', () => {
  const r = run(300, 8, (k) => (k === 150 ? 6 : 0.2))
  assert.equal(r.run, r.asked)
})

test('a clock that only counts whole milliseconds, or stands still, is no trouble', () => {
  const budget = new StepBudget()
  let clock = 0
  budget.clock = () => Math.floor(clock)
  let run = 0
  for (let k = 0; k < 300; k++) {
    clock += 8.3
    const n = budget.allow(17, 0.0167)
    clock += n * 0.2
    budget.ran(n)
    run += n
  }
  assert.ok(run > 0.97 * 300 * 17, `${run}`)
  budget.clock = () => 0
  for (let k = 0; k < 200; k++) {
    budget.allow(17, 0.0167)
    budget.ran(17)
  }
  assert.equal(budget.allow(17, 0.0167), 17)
  assert.equal(budget.allow(0, NaN), 0)
})
