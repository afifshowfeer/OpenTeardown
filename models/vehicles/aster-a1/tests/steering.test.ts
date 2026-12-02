import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { aboutKingpin, geometryFrom, rackJoint, steer, turningCircle } from '../src/sim/steering.ts'

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] = JSON.parse(
  buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12)),
).nodes
const geometry = geometryFrom(nodes.find((n) => n.name === 'Steering_Assembly')!.extras!)
const lock = geometry.maxTurns * 2 * Math.PI
const deg = (r: number) => (r * 180) / Math.PI

test('straight ahead, the wheels point straight', () => {
  const s = steer(geometry, 0)
  // The model stores its points to 0.01 mm, so allow a few hundredths of a degree.
  assert.ok(Math.abs(deg(s.left)) < 0.05 && Math.abs(deg(s.right)) < 0.05)
})

test('turning the wheel left turns both road wheels left, the inner one more (Ackermann)', () => {
  const s = steer(geometry, lock * 0.6)
  assert.ok(s.left > 0 && s.right > 0, `${deg(s.left)} ${deg(s.right)}`)
  assert.ok(s.left > s.right + 0.02, `inner ${deg(s.left).toFixed(1)}° outer ${deg(s.right).toFixed(1)}°`)
  const r = steer(geometry, -lock * 0.6)
  assert.ok(Math.abs(r.right + s.left) < 1e-3 && Math.abs(r.left + s.right) < 1e-3, 'the two sides mirror')
})

test('every tie rod keeps its length', () => {
  let state = steer(geometry, -lock)
  for (let a = -lock; a <= lock + 1e-9; a += lock / 20) {
    state = steer(geometry, a, state)
    for (const [corner, angle] of [[geometry.left, state.left], [geometry.right, state.right]] as const) {
      const end = aboutKingpin(corner, corner.armEnd, angle)
      const joint = rackJoint(corner, state.rackShift)
      const length = Math.hypot(end[0] - joint[0], end[1] - joint[1], end[2] - joint[2])
      assert.ok(Math.abs(length - corner.tieRodLength) < 1e-7, `${a.toFixed(2)} rad: off by ${length - corner.tieRodLength}`)
    }
  }
})

test('full lock and the turning circle are what a small car manages', () => {
  const s = steer(geometry, lock)
  assert.ok(deg(s.left) > 32 && deg(s.left) < 45, `inner wheel at lock ${deg(s.left).toFixed(1)}°`)
  const circle = turningCircle(geometry, s)
  assert.ok(circle > 9 && circle < 11.5, `turning circle ${circle.toFixed(2)} m`)
  assert.ok(deg(s.right) > 25 && deg(s.right) < deg(s.left), `outer wheel at lock ${deg(s.right).toFixed(1)}°`)
  // Rack travel: one and a half turns either way, one pinion circumference a turn.
  assert.ok(Math.abs(Math.abs(s.rackShift) - geometry.pinionRadius * lock) < 1e-9)
})
