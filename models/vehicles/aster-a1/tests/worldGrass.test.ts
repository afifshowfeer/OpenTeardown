import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GRAPHICS } from '../src/scene/graphics.ts'
import { placementMatrix } from '../src/scene/worldData.ts'
import { GrassTrail, TRAIL, wrapped } from '../src/scene/worldGrass.ts'

// The land (world revamp, phase 4): the grass round the camera, the wheel tracks in it, and things that lean.

test('grass: a tuft stays where it is while the camera moves, and is never further off than half its square', () => {
  for (const at of [0.03, 0.5, 0.97]) {
    let last = wrapped(at, -55, 18)
    let jumps = 0
    for (let x = -55; x < 55; x += 0.25) {
      const p = wrapped(at, x, 18)
      assert.ok(Math.abs(p - x) <= 9 + 1e-9)
      if (p !== last) {
        assert.ok(Math.abs(p - last - 18) < 1e-9, 'moves by one whole square, from edge to edge')
        jumps++
      }
      last = p
    }
    assert.ok(jumps >= 5 && jumps <= 7)
  }
})

test('grass: wheels press it along both tracks, behind the car, until it stands up again', () => {
  const trail = new GrassTrail(12)
  // North along x = 5, build axes; the island's z is −y.
  for (let y = 0; y <= 20; y += 0.1) trail.update(5, y, 0, true)
  const front = trail.points[0]
  assert.ok(Math.abs(front.x - (5 - 0.765)) < 1e-9 && Math.abs(front.z - (5 + 0.765)) < 1e-9, 'left wheel to the west, right to the east')
  assert.ok(Math.abs(front.y + 21.275) < 0.11, 'the front axle is ahead of the middle of the car')
  for (let i = 1; i < 12; i++) {
    assert.ok(trail.points[i].y >= trail.points[i - 1].y - 1e-9, 'each point further back')
    assert.ok(trail.worn[i] <= trail.worn[i - 1] + 1e-6, 'and standing up again')
  }
  assert.equal(trail.worn[1], 1)
  assert.ok(trail.worn[11] < 0.15)
})

test('grass: no track across the island when the car is put somewhere else, and none from the air', () => {
  const trail = new GrassTrail(12)
  for (let y = 0; y <= 20; y += 0.1) trail.update(5, y, 0, true)
  trail.update(300, -200, 1, true)
  for (const p of trail.points) assert.ok(Math.hypot(p.x - 300, p.y - 200) < 3)
  trail.update(300.1, -200, 1, false)
  assert.ok(trail.worn.every((w) => w === 0))
})

test('grass: the Light level has a fraction of the blades', () => {
  const blades = (g: (typeof GRAPHICS)['full']) => g.grass.squares.reduce((n, [count]) => n + count * g.grass.blades, 0)
  assert.ok(blades(GRAPHICS.full) >= 60_000 && blades(GRAPHICS.full) <= 110_000)
  assert.ok(blades(GRAPHICS.medium) <= 0.65 * blades(GRAPHICS.full))
  assert.ok(blades(GRAPHICS.light) <= 12_500)
})

test('grass: every level draws with one shader, which has room for its wheel track', () => {
  for (const { grass } of Object.values(GRAPHICS)) assert.ok(grass.trail <= TRAIL, `${grass.trail} points`)
  const trail = new GrassTrail(9, TRAIL)
  assert.deepEqual([trail.points.length, trail.worn.length], [TRAIL, TRAIL])
  for (let y = 0; y <= 20; y += 0.1) trail.update(5, y, 0, true)
  assert.ok(trail.worn[8] < 0.2 && trail.worn[2] > 0.8, 'its own nine points reach as far as they would alone')
  assert.ok(trail.worn.subarray(9).every((w) => w === 0))
})

test('scatter: a placement that leans has its up axis there, and keeps its size and right angles', () => {
  const m = new Float32Array(16)
  placementMatrix([10, 20, 3, 0.7, 1.5, 0.2, -0.1], m, 0)
  const col = (i: number) => [m[i * 4], m[i * 4 + 1], m[i * 4 + 2]]
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const [x, y, z] = [col(0), col(1), col(2)]
  for (const c of [x, y, z]) assert.ok(Math.abs(Math.sqrt(dot(c, c)) - 1.5) < 1e-6)
  for (const d of [dot(x, y), dot(y, z), dot(z, x)]) assert.ok(Math.abs(d) < 1e-6)
  // Build (0.2, -0.1, up) is glTF (0.2, up, 0.1).
  assert.ok(Math.abs(y[0] / 1.5 - 0.2) < 1e-6 && Math.abs(y[2] / 1.5 - 0.1) < 1e-6 && y[1] > 0)
  assert.deepEqual([m[12], m[13], m[14]], [10, 3, -20])
  const det = dot(x, [y[1] * z[2] - y[2] * z[1], y[2] * z[0] - y[0] * z[2], y[0] * z[1] - y[1] * z[0]])
  assert.ok(det > 0, 'not mirrored')
  const still = new Float32Array(16)
  placementMatrix([10, 20, 3, 0.7, 1.5], still, 0)
  assert.ok(Math.abs(still[5] - 1.5) < 1e-6 && Math.abs(still[0] - Math.cos(0.7) * 1.5) < 1e-6)
})
