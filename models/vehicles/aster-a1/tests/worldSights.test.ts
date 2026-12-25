import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { moveAt, versionAt, type Move, type SightsFile, fadeShares } from '../src/scene/worldSights.ts'
import { loadTerrainFromDir } from '@openteardown/drive/world/terrainNode.ts'

// The sights along the roads (src/scene/worldSights.ts, world/wb/bake_sights.py): how they move, which version is drawn, and that
// the export holds what the game asks of it. The last part skips when the export is missing (it is not in git).

const EXPORT = process.env.WB_EXPORT ?? fileURLToPath(new URL('../world/export', import.meta.url))
const skip = existsSync(join(EXPORT, 'sights.json')) ? false : `no sights in ${EXPORT}`
const read = (m: Matrix4) => {
  const at = new Vector3(), turn = new Quaternion(), size = new Vector3()
  m.decompose(at, turn, size)
  return { at, turn, size, nose: new Vector3(1, 0, 0).applyQuaternion(turn), up: new Vector3(0, 1, 0).applyQuaternion(turn) }
}

test('what rocks swings as far one way as the other, about its own place', () => {
  const move: Move = { kind: 'rock', at: [0, 8.6, 3], axis: [0, 0, 1], by: 0.11, period: 7.5, rest: 0.2 }
  let least = 9, most = -9
  for (let t = 0; t < 7.5; t += 0.05) {
    const { at, nose } = read(moveAt(move, t, new Matrix4()))
    assert.ok(at.distanceTo(new Vector3(0, 8.6, 3)) < 1e-6)
    const a = Math.atan2(nose.y, nose.x)
    least = Math.min(least, a)
    most = Math.max(most, a)
  }
  assert.ok(Math.abs(least - 0.09) < 1e-3 && Math.abs(most - 0.31) < 1e-3)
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

test('every sight\'s solid stands in the ground under all of it: none floats over a slope (task 10 phase 1)', { skip }, () => {
  // The lighthouse's top lies 14 m down the slope beside the ridge descent; its solid was one level box standing from 0.5 m under
  // the ground at its own place, up to 3.5 m clear of the ground at the far end, and the bonnet came up under it at (-470, 482)
  // (fuzz seed 1101333487). Now every solid stands from under the lowest ground beneath it (world/wb/zones/sights.py features).
  const T = loadTerrainFromDir(EXPORT, false)
  // Task 10 phase 3: the still sights are felt as pieces fitted to what is drawn (wb/collision.py, standing from under the
  // lowest ground beneath them); the written solids left are the animals' cylinders (they walk off: sightReactions.ts).
  const solids = T.features.filter((f) => f.kind === 'solid' && f.solid !== false && String(f.name ?? '').startsWith('sight_'))
  assert.ok(solids.length >= 12, `${solids.length} sight solids`)
  const floating: string[] = []
  for (const f of solids) {
    const [x, y, z] = f.centre as number[]
    const pts: [number, number][] = []
    let bottom: number
    if (f.shape === 'cylinder') {
      bottom = z - f.height / 2
      pts.push([x, y])
      for (let i = 0; i < 16; i++) pts.push([x + 0.99 * f.radius * Math.cos((i * Math.PI) / 8), y + 0.99 * f.radius * Math.sin((i * Math.PI) / 8)])
    } else {
      bottom = z - f.size[2] / 2
      const c = Math.cos(f.yaw), s = Math.sin(f.yaw), nu = Math.max(2, Math.ceil(f.size[0] / 0.5)), nv = Math.max(2, Math.ceil(f.size[1] / 0.5))
      for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
        const u = 0.99 * f.size[0] * (i / nu - 0.5), v = 0.99 * f.size[1] * (j / nv - 0.5)
        pts.push([x + c * u - s * v, y + s * u + c * v])
      }
    }
    let low = Infinity, at: [number, number] = [x, y]
    for (const [px, py] of pts) {
      const h = T.height(px, py)
      if (h < low) { low = h; at = [px, py] }
    }
    if (bottom > low + 0.01) floating.push(`${f.name} at (${at[0].toFixed(0)}, ${at[1].toFixed(0)}): ${(bottom - low).toFixed(2)} m over the ground`)
  }
  assert.deepEqual(floating, [])
})

test('sights: a change of version fades through, every pixel drawn by exactly one of the two (perf revamp phase 5)', () => {
  // The shader's rule: a share s > 0 draws where the dither b < s; s < 0 draws where b >= 1 + s; s = 1 draws everything.
  const drawn = (s: number, b: number) => (s >= 1 ? true : s > 0 ? b < s : b >= 1 + s)
  for (const k of [0, 0.1, 0.37, 0.5, 0.9, 0.999]) {
    const [main, twin] = fadeShares('change', k)
    for (let r = 0; r < 16; r++) {
      const b = (r + 0.5) / 16
      assert.equal(Number(drawn(main, b)) + Number(drawn(twin, b)), 1, `k ${k}, dither ${b}`)
    }
    // Coming in and going out by themselves: their share of the pixels grows and shrinks with k.
    const share = (s: number) => Array.from({ length: 16 }, (_, r) => drawn(s, (r + 0.5) / 16)).filter(Boolean).length / 16
    assert.ok(Math.abs(share(fadeShares('in', k)[0]) - k) <= 1 / 16 + 1e-9)
    assert.ok(Math.abs(share(fadeShares('out', k)[0]) - (1 - k)) <= 1 / 16 + 1e-9)
  }
})
