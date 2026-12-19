import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { hidden } from '../src/scene/worldAir.ts'
import { islandPlace } from '../src/scene/worldIsland.ts'

const read = (file: string) => JSON.parse(readFileSync(new URL(`../world/export/${file}`, import.meta.url), 'utf8'))
const { fog, sun } = read('atmosphere.json')
const { island_map: map } = read('world.json')

test('the air is clear close by, hides the horizon from the beach, and leaves the island readable from the summit', () => {
  assert.ok(hidden(fog, 50, 0, 2) < 0.03)
  assert.ok(hidden(fog, 2500, 0, 2) > 0.8)
  // From the summit (140 m) down to the far coast, some 900 m away.
  assert.ok(hidden(fog, 900, -138, 142) < 0.35)
  // Looking up is looking through thinner air; the same path hides as much from either end.
  assert.ok(hidden(fog, 800, 100, 2) < hidden(fog, 800, 0, 2))
  assert.ok(Math.abs(hidden(fog, 800, 100, 2) - hidden(fog, 800, -100, 102)) < 1e-9)
  // Where a level sight line takes the simpler sum, the step is under a tenth of a screen's finest shade.
  assert.ok(Math.abs(hidden(fog, 800, 0.069, 2) - hidden(fog, 800, 0.071, 2)) < 0.1 / 255)
})

test('the island map is read at the same place whole and at half size', () => {
  const at = (half: boolean, x: number, y: number) => {
    const p = islandPlace(map, half)
    return [(x + p.a) / p.w, (p.b - y) / p.h]
  }
  // The first point of the picture is its north-west corner, and lands on the middle of its first pixel.
  const [w, h] = map.size
  const [u, v] = at(false, map.origin[0], map.origin[1] + h - 1)
  assert.ok(Math.abs(u - 0.5 / w) < 1e-9 && Math.abs(v - 0.5 / h) < 1e-9)
  // The same ground, half the pixels: the two agree to a fraction of a metre everywhere.
  for (const [x, y] of [[0, 0], [411, 328], [-500, 400]]) {
    const [a, b] = [at(false, x, y), at(true, x, y)]
    assert.ok(Math.abs(a[0] * w - b[0] * Math.floor(w / 2) * 2) < 0.51 && Math.abs(a[1] * h - b[1] * Math.floor(h / 2) * 2) < 0.51)
  }
})

test("the sky's sun and the lamp agree with the baked shadows", () => {
  const [x, y, z] = sun.direction_build
  const [gx, gy, gz] = sun.direction_gltf
  assert.deepEqual([gx, gy, gz], [x, z, -y])
  assert.ok(Math.abs((Math.asin(z) * 180) / Math.PI - sun.elevation_deg) < 0.01)
})
