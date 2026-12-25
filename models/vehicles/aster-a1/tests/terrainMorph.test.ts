import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { arrival, drawnBands, morphBands, morphTargets, morphWeight, Surface, type ChunkMesh } from '../src/scene/terrainMorph.ts'

// Perf revamp phase 5: the land's levels blend into each other (terrainMorph.ts). Read from the real export.

const EXPORT = fileURLToPath(new URL('../world/export/', import.meta.url))
const manifest = JSON.parse(readFileSync(EXPORT + 'world.json', 'utf8')) as {
  terrain: { levels: { band_m: number; step_m: number }[]; chunks: { i: number; j: number; flat: boolean; lods: { file: string; node: string }[] }[] }
}

/** Every node of the given terrain files, as ChunkMesh. */
async function meshes(files: string[]) {
  const require = createRequire(import.meta.url)
  const { NodeIO } = require('@gltf-transform/core')
  const { ALL_EXTENSIONS } = require('@gltf-transform/extensions')
  const draco3d = require('draco3dgltf')
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() })
  const out = new Map<string, ChunkMesh>()
  for (const file of files) {
    const doc = await io.read(EXPORT + file)
    for (const node of doc.getRoot().listNodes()) {
      const prim = node.getMesh()?.listPrimitives()[0]
      if (!prim) continue
      out.set(node.getName(), {
        position: prim.getAttribute('POSITION').getArray(),
        normal: prim.getAttribute('NORMAL').getArray(),
        index: prim.getIndices().getArray(),
        at: node.getTranslation(),
        scale: node.getScale()[0],
      })
    }
  }
  return out
}

const cellsOf = (level: number) => 64 / manifest.terrain.levels[level].step_m

test('terrain morph: a chunk is drawn as before inside its band, blends past it, and the last level never blends', () => {
  const bands = manifest.terrain.levels.map((l, i, all) => (i === all.length - 1 ? Infinity : l.band_m))
  const m = morphBands(bands), drawn = drawnBands(bands)
  for (let level = 0; level < 4; level++) {
    // Nothing inside the band: the land there is drawn exactly as it was.
    assert.equal(morphWeight(m[level], bands[level]), 0)
    // All the way by the time the chunk switches to the next level.
    assert.equal(morphWeight(m[level], drawn[level]), 1)
    assert.ok(drawn[level] > bands[level] && drawn[level] < bands[level + 1])
  }
  assert.equal(morphWeight(m[4], 5000), 0)
  assert.equal(drawn[4], Infinity)
})

test('terrain morph: a level 0 chunk blended all the way meets its level 1 neighbour on their shared edge', async () => {
  // Page (3, 3) holds chunks i, j = 12..15; T_12_12 and its neighbour T_13_12 share the edge x = 64 m.
  const m = await meshes(['terrain/lod0_3_3.glb', 'terrain/lod1_3_3.glb', 'terrain/lod2.glb'])
  const fine = m.get('T_12_12_L0')!, own = new Surface(fine, cellsOf(0))
  const next = new Surface(m.get('T_12_12_L1')!, cellsOf(1))
  assert.ok(own.ok && next.ok)
  const t = morphTargets(fine, own, next)
  const neighbour = new Surface(m.get('T_13_12_L1')!, cellsOf(1))
  const out = [0, 0, 0, 0]
  let onEdge = 0, worst = 0
  const p = fine.position
  for (let i = 0; i < p.length / 3; i++) {
    const x = fine.at[0] + fine.scale * p[i * 3], z = fine.at[2] + fine.scale * p[i * 3 + 2]
    const y = fine.at[1] + fine.scale * p[i * 3 + 1]
    own.at(x, z, out)
    if (Math.abs(x - 64) > 1e-6 || y < out[0] - 1e-6) continue
    onEdge++
    neighbour.at(x, z, out)
    worst = Math.max(worst, Math.abs(fine.at[1] + fine.scale * t.mz[i] - out[0]))
  }
  assert.equal(onEdge, 65, 'every top vertex along the edge')
  assert.ok(worst < 0.003, `on the edge the blended chunk is within 3 mm of its neighbour (worst ${worst} m)`)
})

test('terrain morph: a surface gives back its own vertices, and a blend that is not wanted moves nothing', async () => {
  const m = await meshes(['terrain/lod1_3_3.glb'])
  const mesh = m.get('T_13_13_L1')!, own = new Surface(mesh, cellsOf(1))
  const out = [0, 0, 0, 0]
  const p = mesh.position
  for (let i = 0; i < p.length / 3; i++) {
    const x = mesh.at[0] + mesh.scale * p[i * 3], z = mesh.at[2] + mesh.scale * p[i * 3 + 2]
    own.at(x, z, out)
    assert.ok(mesh.at[1] + mesh.scale * p[i * 3 + 1] <= out[0] + 1e-4, 'nothing above the top surface')
  }
  const t = morphTargets(mesh, own, null)
  for (let i = 0; i < p.length / 3; i++) assert.ok(Math.abs(t.mz[i] - p[i * 3 + 1]) < 1e-3)
})

test('terrain pages: when the camera comes within reach of a chunk, going as it goes', () => {
  const chunk = [100, -10, 164, 54]
  // 10 m/s straight at it: within 20 m of its edge (x = 80) after 8 s.
  assert.equal(arrival(chunk, 20, 0, 0, 10, 0, 10), 8)
  assert.equal(arrival(chunk, 20, 0, 0, 10, 0, 4), Infinity, 'not within the time asked')
  assert.equal(arrival(chunk, 20, 0, 0, -10, 0, 10), Infinity, 'going away')
  assert.equal(arrival(chunk, 20, 0, 100, 10, 0, 20), Infinity, 'passing wide of it')
  assert.equal(arrival(chunk, 20, 90, 0, 0, 0, 4), 0, 'already within reach, standing')
})
