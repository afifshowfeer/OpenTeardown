// The loading panel's count of the island's files (ui/loadWatch.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { islandProgress } from '../src/ui/loadWatch.ts'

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
