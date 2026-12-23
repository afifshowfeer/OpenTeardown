import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { DIALS, GLASS, needleAngle, TELLTALE_AT, TELLTALE_SIZE } from '../src/scene/clusterFace.ts'

const cockpit = readFileSync(new URL('../blender/cockpit.py', import.meta.url), 'utf8')

test('the cluster face matches the glass and the warning symbols the model builds', () => {
  const half = /CLUSTER_HALF = \(([\d.]+), ([\d.]+)\)/.exec(cockpit)!
  assert.deepEqual([Number(half[1]), Number(half[2])], [GLASS.w, GLASS.h])
  assert.equal(Number(/TELLTALE_SIZE = ([\d.]+)/.exec(cockpit)![1]), TELLTALE_SIZE)
  const places = /TELLTALE_AT = \{([^}]+)\}/.exec(cockpit)![1]
  const built = Object.fromEntries([...places.matchAll(/"(\w+)": \((-?[\d.]+), (-?[\d.]+)\)/g)].map((m) => [m[1], [Number(m[2]), Number(m[3])]]))
  assert.deepEqual(built, TELLTALE_AT)
})

test('the dials stay on the glass, clear of the warning symbols', () => {
  for (const d of Object.values(DIALS)) {
    assert.ok(Math.abs(d.x) + d.r <= GLASS.w && Math.abs(d.y) + d.r <= GLASS.h, 'on the glass')
    for (const [u, v] of Object.values(TELLTALE_AT)) {
      assert.ok(Math.hypot(u - d.x, v - d.y) > d.r + TELLTALE_SIZE * 0.6, `symbol at ${u}, ${v} clear of the dial at ${d.x}`)
    }
  }
})

test('the needles sweep 270° clockwise from lower left, and stop at the ends', () => {
  const deg = (a: number) => (a * 180) / Math.PI
  assert.equal(deg(needleAngle(0, 200)), 225)
  assert.equal(deg(needleAngle(100, 200)), 90)
  assert.equal(deg(needleAngle(200, 200)), -45)
  assert.equal(needleAngle(-5, 7), needleAngle(0, 7))
  assert.equal(needleAngle(9, 7), needleAngle(7, 7))
  // The limiter (6380 r/min) falls in the red zone.
  assert.ok(6.38 > DIALS.revs.red && 6.38 < DIALS.revs.max)
})
