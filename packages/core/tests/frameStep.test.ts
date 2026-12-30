import assert from 'node:assert/strict'
import { test } from 'node:test'
import { frameStep } from '../src/frameStep.ts'

// The step every frame callback uses (src/frameStep.ts).

test('an ordinary frame passes as it is, and a stalled one is cut short', () => {
  assert.equal(frameStep(1 / 60), 1 / 60)
  assert.equal(frameStep(3), 0.1)
  assert.equal(frameStep(3, 0.25), 0.25)
})

test('time never runs backwards, and a step is always a number', () => {
  for (const wrong of [0, -0.016, -159983, NaN, -Infinity]) assert.equal(frameStep(wrong), 0, String(wrong))
  assert.equal(frameStep(Infinity), 0.1)
})

test('an easing fed such steps stays where it was, where the bare step sent it to infinity', () => {
  const ease = (at: number, step: number) => at + (1 - at) * (1 - Math.exp(-8 * step))
  assert.equal(ease(0.5, frameStep(-159983)), 0.5)
  assert.ok(!Number.isFinite(ease(0.5, -159983)))
})
