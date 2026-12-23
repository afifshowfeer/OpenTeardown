import assert from 'node:assert/strict'
import { test } from 'node:test'
import { currentPaint, finishOf, usePaint } from '../src/paint.ts'
import type { Paints } from '../src/views.ts'

const paints: Paints = {
  material: 'Paint',
  choices: [
    { name: 'Blue', colour: '#12406F', metalness: 0.85, roughness: 0.38 },
    { name: 'White', colour: '#E9EBEA', metalness: 0, roughness: 0.45 },
  ],
}

test('paint: the first choice is the model own, an unknown name falls back to it', () => {
  assert.equal(currentPaint(paints, undefined).name, 'Blue')
  assert.equal(currentPaint(paints, 'White').name, 'White')
  assert.equal(currentPaint(paints, 'Gone').name, 'Blue')
})

test('paint: colours are given as seen and used in linear light', () => {
  const f = finishOf(paints.choices[1])
  // #E9 is 0.914 as seen, 0.815 in linear light.
  assert.ok(Math.abs(f.color.r - 0.815) < 0.005, String(f.color.r))
  assert.equal(f.metalness, 0)
  assert.equal(f.roughness, 0.45)
})

test('paint: each model keeps its own colour and roof, without storage', () => {
  const { pick, setRoof } = usePaint.getState()
  pick('car', 'White')
  setRoof('car', true)
  pick('other', 'Blue')
  assert.equal(usePaint.getState().paint.car, 'White')
  assert.equal(usePaint.getState().paint.other, 'Blue')
  assert.equal(usePaint.getState().roof.car, true)
  assert.equal(usePaint.getState().roof.other, undefined)
})
