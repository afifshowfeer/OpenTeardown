/**
 * Task 10 phase 3, steps 3 and 4 (provisional): sheep walk away from a slow car and stand before a fast one, their solid
 * going with them; the rocking stone swings when hit and comes to rest; a sight is found once, within its reach.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SightReactions } from '../src/sim/sightReactions.ts'
import { newlyFound, type FoundSight } from '../src/sim/found.ts'
import type { Solid } from '@openteardown/drive/world/ground.ts'

function flock() {
  const solid = { shape: 'cylinder', x: 10, y: 0, radius: 0.585, z0: -0.5, z1: 0.9 } as Solid & { shape: 'cylinder' }
  const r = new SightReactions([{ index: 0, sight: 'west_flock', g: 'sheep_0_false', x: 10, y: 0 }, { index: 1, sight: 'rocking_stone', g: 'rocking_stone', x: 40, y: 0 }],
    (x, y, d) => (Math.hypot(solid.x - x, solid.y - y) < d + solid.radius ? [solid] : []))
  return { r, solid }
}

test('a sheep walks away from a car coming slowly, and its solid goes with it; it stands before a fast one', () => {
  const slow = flock()
  for (let t = 0; t < 4; t += 1 / 60) slow.r.step(4 + t * 2, 0, 2, 0, false, 1 / 60) // 7 km/h, coming
  const s = slow.r.sheepAt(0)!
  assert.ok(s.dx > 2, `moved ${s.dx.toFixed(2)} m away`)
  assert.ok(Math.hypot(s.dx, s.dy) <= 3.5 + 1e-9, 'no further than 3.5 m')
  assert.equal(slow.solid.x, 10 + s.dx, 'its solid with it')
  const fast = flock()
  for (let t = 0; t < 0.4; t += 1 / 60) fast.r.step(2 + t * 14, 0, 14, 0, false, 1 / 60) // 50 km/h
  assert.equal(fast.r.sheepAt(0)!.dx, 0, 'stood its ground')
  // Home again once the car has gone.
  for (let t = 0; t < 20; t += 1 / 60) slow.r.step(-40, 0, 0, 0, false, 1 / 60)
  assert.equal(slow.r.sheepAt(0)!.dx, 0)
  assert.equal(slow.solid.x, 10)
})

test('the rocking stone swings when hit and comes to rest', () => {
  const { r } = flock()
  r.step(36, 0, 5, 0, true, 1 / 60)
  let most = 0
  for (let t = 0; t < 2; t += 1 / 60) { r.step(36, 0, 0, 0, false, 1 / 60); most = Math.max(most, Math.abs(r.rockAt(1)!.angle)) }
  assert.ok(most > 0.01 && most <= 0.05, `swung ${most.toFixed(3)} rad`)
  for (let t = 0; t < 10; t += 1 / 60) r.step(36, 0, 0, 0, false, 1 / 60)
  assert.equal(r.rockAt(1)!.angle, 0, 'at rest')
  assert.equal(r.rockAt(0), null)
})

test('a sight is found within its reach, once', () => {
  const sights: FoundSight[] = [{ name: 'well', view: 'An old stone well', large: false, at: [0, 0], reach: 11 }]
  assert.equal(newlyFound(sights, new Set(), 12, 0), null)
  assert.equal(newlyFound(sights, new Set(), 10, 0)?.name, 'well')
  assert.equal(newlyFound(sights, new Set(['well']), 0, 0), null)
})
