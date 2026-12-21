import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Buzz, BUZZ, EngineHum, HUM } from '../src/sim/feel.ts'

// What a phone that can vibrate lets the player feel: hard knocks (world revamp 6.7) and the engine's beat.

test('buzz: for bump stops and the underside, not for anything else, and not one on top of another', () => {
  const b = new Buzz()
  assert.equal(b.next([], 0), 0)
  assert.equal(b.next([{ kind: 'reboundStop' }, { kind: 'abs' }], 0), 0)
  assert.equal(b.next([{ kind: 'bumpStop' }], 0), BUZZ.bumpStop)
  assert.equal(b.next([{ kind: 'underbody' }], 50), 0)
  assert.equal(b.next([{ kind: 'bumpStop' }, { kind: 'underbody' }], 200), BUZZ.underbody)
})

const sum = (run: number[]) => run.reduce((a, b) => a + b, 0)

test('engine beat: one pulse per engine cycle at any revs, frame after frame, with whole positive times', () => {
  let before = 0
  for (const rpm of [780, 1500, 3000, 4500, 6500]) {
    const h = new EngineHum()
    let pulses = 0
    for (let now = 0; now < 10000; now += 1000 / 60) {
      const run = h.next(now, rpm, 1)
      if (!run) continue
      assert.equal(run.length % 2, 1)
      assert.ok(run.every((ms) => Number.isInteger(ms) && ms > 0), `${rpm}: ${run}`)
      assert.ok(sum(run) < 400)
      pulses += (run.length + 1) / 2
    }
    // A run waits for the next frame, so a few per cent slower than the engine at most.
    const wanted = (rpm / 120) * 10
    assert.ok(pulses > wanted * 0.9 && pulses < wanted * 1.05, `${rpm} rpm: ${pulses} pulses, wanted ${wanted}`)
    assert.ok(pulses > before)
    before = pulses
  }
})

test('engine beat: more throttle is a longer pulse, slow motion a slower beat, and a standing engine is still', () => {
  assert.equal(new EngineHum().next(0, 780, 0)![0], HUM.pulse)
  assert.equal(new EngineHum().next(0, 780, 1)![0], HUM.pulse + HUM.throttle)
  assert.equal(new EngineHum().next(0, 0, 1), null)
  assert.equal(new EngineHum().next(0, NaN, 1), null)
  const h = new EngineHum()
  assert.equal(h.next(0, 780, 0, 0.1)!.length, 1)
  assert.equal(h.next(1500, 780, 0, 0.1), null)
  assert.ok(h.next(1540, 780, 0, 0.1))
})

test('engine beat: waits for a knock, and is cut off only while it is playing', () => {
  const h = new EngineHum()
  assert.ok(h.next(0, 3000, 0.5))
  h.hold(20, BUZZ.underbody)
  assert.equal(h.stop(30), false, 'the knock is left alone')
  h.hold(20, BUZZ.underbody)
  assert.equal(h.next(20 + BUZZ.underbody, 3000, 0.5), null)
  assert.ok(h.next(200, 3000, 0.5))
  assert.equal(h.stop(210), true)
  assert.equal(h.stop(211), false)
})
