// What a drive says while it opens: the count of the island's files, and how long the rest may take (ui/loadWatch.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { islandProgress, timeLeft } from '../src/ui/loadWatch.ts'

test('counts each island file once, sized from world.json, and the last arrival', () => {
  const at = (name: string, responseEnd: number, encodedBodySize = 0) => ({ name, responseEnd, encodedBodySize })
  const p = islandProgress([
    at('https://x.app/worlds/aster-a1/world.json', 100),
    at('https://x.app/worlds/aster-a1/terrain/lod0_0_0.1a2b3c4d.glb?v=2', 300), // a built site's name
    at('https://x.app/worlds/aster-a1/world.json', 400), // the second reader's copy
    at('https://x.app/assets/index-abc.js', 900, 5e6), // not the island
    at('https://x.app/worlds/aster-a1/new.bin', 250, 1e6), // not in world.json: the browser's count
  ], { 'world.json': 2e6, 'terrain/lod0_0_0.glb': 5e5 })
  assert.equal(p.files, 3)
  assert.equal(p.mb, 3.5)
  assert.equal(p.lastAt, 300)
  assert.deepEqual(islandProgress([], null), { mb: 0, files: 0, lastAt: null })
})

test('says how long the rest takes only once it can', () => {
  assert.equal(timeLeft(10, 30, 10, 2), null) // too early
  assert.equal(timeLeft(0.5, 30, 0.5, 20), null) // next to nothing in
  assert.equal(timeLeft(10, null, 10, 20), null) // world.json is not in yet
  assert.equal(timeLeft(29, 30, 29, 20), null) // nearly there
  assert.equal(timeLeft(30.4, 30, 30, 20), null)
  assert.equal(timeLeft(10, 30, 10, 5), 10)
  assert.equal(timeLeft(10, 30, 10, 11), 25)
  assert.equal(timeLeft(3, 30, 3, 15), 150)
  // Tried again with 20 MB in: the pace is this try's own.
  assert.equal(timeLeft(22, 30, 2, 10), 40)
})
