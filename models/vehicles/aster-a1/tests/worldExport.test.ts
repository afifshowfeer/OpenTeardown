import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { ImpostorSpec } from '../src/scene/worldImpostor.ts'
import { noiseTile } from '../src/scene/groundNoise.ts'
import { LAYERS, type GroundLayer } from '../src/scene/worldGround.ts'
import { textureFile, type MaterialMaps } from '../src/scene/worldTextures.ts'

const EXPORT = new URL('../world/export/', import.meta.url)
const path = (file: string) => fileURLToPath(new URL(file, EXPORT))
const manifest = JSON.parse(readFileSync(path('world.json'), 'utf8'))
const scatter = JSON.parse(readFileSync(path('scatter.json'), 'utf8'))

interface Gltf { materials: { name: string; extras?: { maps?: MaterialMaps } }[]; images?: unknown[] }
/** The JSON part of a .glb. */
function glb(file: string): Gltf {
  const b = readFileSync(path(file))
  return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8'))
}

/** Every texture the ground, the sea, the objects, the scatter and its far pictures name. */
function named() {
  const files = new Set<string>()
  for (const l of manifest.ground.layers as GroundLayer[]) files.add(l.colour).add(l.normal)
  files.add(manifest.sea.normal)
  for (const kind of Object.values(scatter.kinds) as { far: { impostor?: ImpostorSpec } }[]) {
    if (kind.far.impostor) files.add(kind.far.impostor.map).add(kind.far.impostor.normal)
  }
  for (const file of ['objects.glb', 'scatter.glb']) {
    for (const m of glb(file).materials) {
      const maps = m.extras?.maps ?? {}
      for (const f of [maps.map, maps.orm, maps.normal]) if (f) files.add(f)
    }
  }
  return files
}

test('every texture a material names is there, whole and at half size, as KTX2', () => {
  const files = named()
  assert.ok(files.size > 80)
  for (const file of files) {
    for (const half of [false, true]) {
      const b = readFileSync(path(textureFile(file, half)))
      assert.equal(b.subarray(1, 7).toString('latin1'), 'KTX 20', `${file} (half: ${half})`)
      const [w, h] = [b.readUInt32LE(20), b.readUInt32LE(24)]
      assert.ok(w % 4 === 0 && h % 4 === 0 && b.readUInt32LE(40) > 1, `${file}: ${w} x ${h} needs whole blocks and mipmaps`)
    }
  }
  // None left over, so nothing is downloaded or kept in git for nothing.
  for (const f of readdirSync(path('textures'))) if (f.endsWith('.ktx2')) assert.ok(files.has(`textures/${f}`), `${f} is not used`)
})

test("the ground's layers are the shader's, in its order, and all one size: they are stacked in texture arrays", () => {
  const layers = manifest.ground.layers as GroundLayer[]
  assert.deepEqual(layers.map((l) => l.name), [...LAYERS])
  for (const half of [false, true]) {
    const sizes = new Set(layers.flatMap((l) => [l.colour, l.normal]).map((f) => {
      const b = readFileSync(path(textureFile(f, half)))
      return `${b.readUInt32LE(20)} x ${b.readUInt32LE(24)}, ${b.readUInt32LE(40)} mipmaps`
    }))
    assert.equal(sizes.size, 1, [...sizes].join('; '))
  }
})

test('what lies on the land says where on its road it is and what it is made of', () => {
  for (const name of ['WB_ground', 'WB_ground_standing']) {
    assert.ok(glb('objects.glb').materials.some((m) => m.name === name), name)
  }
  // The roads' surfaces are the shader's business, not materials of their own.
  for (const m of glb('objects.glb').materials) assert.ok(!/^WB_(asphalt|gravel|dirt|mud)$/.test(m.name), m.name)
})

test('the noise the ground is mixed with covers 0 to 1 evenly, so a threshold is a share of the land', () => {
  const tile = noiseTile()
  for (let c = 0; c < 4; c++) {
    let below = 0
    for (let i = c; i < tile.length; i += 4) if (tile[i] < 64) below++
    assert.ok(Math.abs(below / (tile.length / 4) - 0.25) < 0.02, `channel ${c}: ${below}`)
  }
})

test('first load within the targets (WORLD_REVAMP 3): 30 MB, and 18 MB on phones', () => {
  assert.ok(manifest.totals.first_load_mb <= 30, `${manifest.totals.first_load_mb} MB`)
  assert.ok(manifest.totals.first_load_light_mb <= 18, `${manifest.totals.first_load_light_mb} MB`)
  for (const [file, bytes] of Object.entries(manifest.files)) assert.equal(statSync(path(file)).size, bytes, file)
})

test("the site serves three's own Basis transcoder", () => {
  for (const f of ['basis_transcoder.js', 'basis_transcoder.wasm']) {
    const ours = fileURLToPath(new URL(`../../../../apps/explorer/public/basis/${f}`, import.meta.url))
    const threes = fileURLToPath(new URL(`../../../../node_modules/three/examples/jsm/libs/basis/${f}`, import.meta.url))
    assert.ok(existsSync(ours) && readFileSync(ours).equals(readFileSync(threes)), `copy ${f} again from three`)
  }
})
