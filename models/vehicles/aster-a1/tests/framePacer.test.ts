import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FramePacer } from '../src/scene/graphics.ts'

// The frame pacer (src/scene/graphics.ts, perf revamp phase 7): an even 60 a second where the screen allows, else a steady 30.

/** Screen frames of `ms` for `seconds`: how many were drawn, and the gaps between them (ms). */
function run(p: FramePacer, ms: number, seconds: number, at = { t: 1000 }, onDrawn?: (gap: number) => void) {
  const gaps: number[] = []
  let last = NaN
  for (let i = 0; i < (seconds * 1000) / ms; i++) {
    at.t += ms
    if (!p.tick(at.t)) continue
    if (last === last) {
      gaps.push(at.t - last)
      onDrawn?.(at.t - last)
    }
    last = at.t
  }
  return gaps
}

test('a 120 Hz screen draws every second frame, a 60 Hz one every frame, a 90 Hz one every second (45 a second)', () => {
  for (const [hz, every] of [[120, 2], [60, 1], [90, 2], [144, 2], [50, 1], [30, 1]] as const) {
    const p = new FramePacer()
    run(p, 1000 / hz, 2)
    const gaps = run(p, 1000 / hz, 2)
    assert.equal(p.every, every, `${hz} Hz`)
    // Even: every gap the same number of screen frames.
    for (const g of gaps) assert.ok(Math.abs(g - (every * 1000) / hz) < 1e-6, `${hz} Hz: ${g} ms`)
  }
})

test('a held clock draws every frame', () => {
  const p = new FramePacer()
  run(p, 1000 / 120, 2)
  for (let i = 0; i < 10; i++) assert.equal(p.tick(5000), true)
})

test('frames late with nothing left to give halve the rate after a while, only where allowed and only down to 30', () => {
  const p = new FramePacer()
  const at = { t: 1000 }
  run(p, 1000 / 60, 1, at)
  // Not allowed (on Auto with a level below): never halved.
  run(p, 1000 / 60, 5, at, (gap) => p.drawn(gap, true, false))
  assert.equal(p.halved, false)
  let changed = 0
  run(p, 1000 / 60, 2.5, at, (gap) => { if (p.drawn(gap, true, true)) changed++ })
  assert.equal(p.halved, false)
  run(p, 1000 / 60, 1, at, (gap) => { if (p.drawn(gap, true, true)) changed++ })
  assert.equal(p.halved, true)
  assert.equal(changed, 1)
  const gaps = run(p, 1000 / 60, 2, at, (gap) => p.drawn(gap, true, true))
  for (const g of gaps) assert.ok(Math.abs(g - 2000 / 60) < 1e-6, `${g} ms`)
  // A 30 Hz screen is never halved.
  const q = new FramePacer()
  const at2 = { t: 1000 }
  run(q, 1000 / 30, 1, at2)
  run(q, 1000 / 30, 6, at2, (gap) => q.drawn(gap, true, true))
  assert.equal(q.halved, false)
})

test('from 30 it tries 60 again, and waits twice as long after a try that fails', () => {
  const p = new FramePacer()
  const at = { t: 1000 }
  run(p, 1000 / 60, 1, at)
  run(p, 1000 / 60, 4, at, (gap) => p.drawn(gap, true, true))
  assert.equal(p.halved, true)
  // Ten seconds at 30 (one has gone already), then a try; still late, so back to 30 within about a second.
  run(p, 1000 / 60, 9.3, at, (gap) => p.drawn(gap, true, true))
  assert.equal(p.halved, false)
  run(p, 1000 / 60, 1.2, at, (gap) => p.drawn(gap, true, true))
  assert.equal(p.halved, true)
  // The next try waits twenty seconds.
  run(p, 1000 / 60, 15, at, (gap) => p.drawn(gap, true, true))
  assert.equal(p.halved, true)
  run(p, 1000 / 60, 5.5, at, (gap) => p.drawn(gap, true, true))
  assert.equal(p.halved, false)
  // This one holds: 60 it stays.
  run(p, 1000 / 60, 10, at, (gap) => p.drawn(gap, false, true))
  assert.equal(p.halved, false)
  assert.equal(p.every, 1)
})
