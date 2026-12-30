/** How fast the graphics chip is (src/chip.ts): the timing's rules on made-up clocks, no browser. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canvasFor, ROUND_MS, timeRounds } from '../src/chip.ts'

/** A chip that takes `ms` a round, and `first` more the first time it is asked. */
function timed(ms: number, { first = 0, step = 0 } = {}) {
  let t = 0, asked = 0
  const best = timeRounds((n) => { t += n * ms + (asked++ ? 0 : first) }, () => (step ? Math.floor(t / step) * step : t))
  return { best, took: t }
}

test('chip: a fast chip and a slow one are told apart, in a few hundredths of a second', () => {
  for (const ms of [0.01, 0.1, 1, 10]) {
    const { best, took } = timed(ms)
    assert.ok(Math.abs(best! / ms - 1) < 0.01, `${ms} ms a round`)
    assert.ok(took < 100, `${took} ms for it`)
  }
})

test('chip: a strong chip that takes seconds to wake up is not taken for a slow one', () => {
  assert.ok(Math.abs(timed(0.02, { first: 2800 }).best! / 0.02 - 1) < 0.01)
})

test('chip: a chip at its slowest is let go after a few timings', () => {
  assert.ok(timed(80).took <= 400)
})

test('chip: a clock that does not say gives no answer rather than a wrong one', () => {
  assert.equal(timeRounds(() => {}, () => 0), null)
  assert.ok(Math.abs(timed(0.5, { step: 1 }).best! / 0.5 - 1) < 0.25, 'a clock of whole milliseconds will do')
})

test('chip: the canvas is as sharp as the screen up from a weak chip, and where nothing is known', () => {
  assert.deepEqual(canvasFor(null), canvasFor(ROUND_MS / 0.02))
  assert.deepEqual(canvasFor(0.01), { dpr: [1, 1], gl: { antialias: false } })
})
