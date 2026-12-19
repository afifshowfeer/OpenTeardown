import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { moveAt, versionAt, type Move, type SightsFile } from '../src/scene/worldSights.ts'

// The sights along the roads (src/scene/worldSights.ts, world/wb/bake_sights.py): how they move, which version is drawn, and that
// the export holds what the game asks of it. The last part skips when the export is missing (it is not in git).

const EXPORT = process.env.WB_EXPORT ?? fileURLToPath(new URL('../world/export', import.meta.url))
const skip = existsSync(join(EXPORT, 'sights.json')) ? false : `no sights in ${EXPORT}`
const read = (m: Matrix4) => {
  const at = new Vector3(), turn = new Quaternion(), size = new Vector3()
  m.decompose(at, turn, size)
  return { at, turn, size, nose: new Vector3(1, 0, 0).applyQuaternion(turn), up: new Vector3(0, 1, 0).applyQuaternion(turn) }
}

test("the wheel's cars hang upright and keep to its rim", () => {
  const move: Move = { kind: 'hang', at: [0, 12, 0], r: 10, phase: 1, rate: 0.1, by: 0.09, period: 3 }
  const rim: Move = { kind: 'spin', at: [0, 12, 0], axis: [0, 0, -1], rate: 0.1 }
  for (let t = 0; t < 70; t += 3.3) {
    const { at, up } = read(moveAt(move, t, new Matrix4()))
    assert.ok(Math.abs(at.distanceTo(new Vector3(0, 12, 0)) - 10) < 1e-6)
    assert.ok(up.y > 0.99)
    // The same place as a point fixed to the rim.
    const pin = new Vector3(10 * Math.sin(1), 10 * Math.cos(1), 0).applyMatrix4(moveAt(rim, t, new Matrix4()))
    assert.ok(pin.distanceTo(at) < 1e-6)
  }
})

test('gulls fly nose first, either way round', () => {
  for (const period of [20, -17]) {
    const move: Move = { kind: 'round', at: [5, 30, -2], r: [24, 15], period, phase: 0.7, lean: 0.45, lift: 1.6, by: 0 }
    for (let t = 0; t < 20; t += 1.7) {
      const a = read(moveAt(move, t, new Matrix4()))
      const b = read(moveAt(move, t + 0.01, new Matrix4()))
      const way = b.at.clone().sub(a.at).setY(0).normalize()
      assert.ok(way.dot(a.nose.clone().setY(0).normalize()) > 0.999, `at ${t} s`)
      // It leans into the turn: its back is tipped towards the middle.
      assert.ok(a.up.dot(new Vector3(5, 0, -2).sub(a.at).setY(0)) > 0)
    }
  }
})

test('better versions come nearer, and one that has come holds on a little', () => {
  for (const full of [true, false]) {
    let last = 0
    for (let d = 1; d < 3000; d += 5) {
      const v = versionAt(2, d, full)
      assert.ok(v >= last)
      last = v
    }
    assert.equal(last, 3)
  }
  assert.equal(versionAt(12, 130, true), 0)
  assert.equal(versionAt(12, 135, true), 1)
  assert.equal(versionAt(12, 135, true, 0), 0)
  assert.equal(versionAt(0.5, 5, false), 1, 'phones never ask for the near version, which they do not load')
})

test('the export has every sight the game places', { skip }, () => {
  const file: SightsFile = JSON.parse(readFileSync(join(EXPORT, 'sights.json'), 'utf8'))
  const names = new Set(Object.keys(file.geometries))
  assert.ok(file.things.length > 80)
  for (const t of file.things) {
    assert.ok(names.has(t.g), t.g)
    assert.equal(t.m.length, 9)
    if (t.move) for (const v of moveAt(t.move, 12.3, new Matrix4()).elements) assert.ok(Number.isFinite(v), t.g)
  }
  for (const [name, g] of Object.entries(file.geometries)) {
    assert.ok(g.triangles[0] >= g.triangles[1] && g.triangles[1] >= g.triangles[2], `${name}: ${g.triangles}`)
    assert.equal(g.vertices.length, 3)
  }
  for (const f of Object.values(file.files)) assert.ok(existsSync(join(EXPORT, f)), f)
})
