import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { ImpostorSpec } from '../src/scene/worldImpostor.ts'
import { noiseTile } from '../src/scene/groundNoise.ts'
import { standOff } from '../src/scene/worldScatter.ts'
import { LAYERS, type GroundLayer } from '../src/scene/worldGround.ts'
import { REACH, seen, unpack, type StonesSpec } from '../src/scene/worldStones.ts'
import { textureFile, type MaterialMaps } from '../src/scene/worldTextures.ts'

// WB_EXPORT points at a trial build.
const EXPORT = process.env.WB_EXPORT ? pathToFileURL(`${process.env.WB_EXPORT}/`) : new URL('../world/export/', import.meta.url)
const path = (file: string) => fileURLToPath(new URL(file, EXPORT))
const manifest = JSON.parse(readFileSync(path('world.json'), 'utf8'))
const scatter = JSON.parse(readFileSync(path('scatter.json'), 'utf8'))

interface Gltf {
  materials: { name: string; extras?: { maps?: MaterialMaps } }[]
  meshes: { primitives: { material: number; attributes: Record<string, number> }[] }[]
  images?: unknown[]
}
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
  const all = glb('objects.glb')
  for (const name of ['WB_ground', 'WB_ground_rough', 'WB_ground_standing']) {
    const made = all.materials.findIndex((m) => m.name === name)
    assert.ok(made >= 0, name)
    const parts = all.meshes.flatMap((m) => m.primitives).filter((p) => p.material === made)
    assert.ok(parts.length > 0, name)
    for (const p of parts) {
      for (const a of ['_ROAD', '_ALONG', '_KIND']) assert.ok(a in p.attributes, `${name}: ${a}`)
      // The rough roads' shader reads water, hollows, rims and the wheels' line as well.
      assert.equal('_DETAIL' in p.attributes, name !== 'WB_ground', name)
    }
  }
  // The roads' surfaces are the shader's business, not materials of their own.
  for (const m of glb('objects.glb').materials) assert.ok(!/^WB_(asphalt|gravel|dirt|mud)$/.test(m.name), m.name)
})

test('the loose stones lie beside the roads or in them, the largest first in every chunk, and few reach far', () => {
  const spec = manifest.stones as StonesSpec
  const { place, look } = unpack(spec, readFileSync(path(spec.file)))
  assert.ok(spec.count > 50_000 && spec.count < 160_000, `${spec.count}`)
  assert.equal(spec.chunks.reduce((n, c) => n + c[4], 0), spec.count)
  for (const [west, south, low, first, count] of spec.chunks) {
    for (let i = first; i < first + count; i++) {
      const [x, y, z, r] = place.subarray(i * 4, i * 4 + 4)
      assert.ok(x >= west - 1e-3 && x <= west + spec.chunk_m + 1e-3 && -z >= south - 1e-3 && -z <= south + spec.chunk_m + 1e-3 && y >= low - 1e-3)
      assert.ok(r >= 0.004 && r < 0.1)
      assert.ok(i === first || r <= place[i * 4 - 1], 'largest first')
      assert.ok(look[i * 4 + 1] >> 5 < spec.kinds.length)
    }
    // Near by all of them are drawn, further off the larger ones, past the limit none.
    const { per, most } = REACH.full
    assert.equal(seen(place, first, count, 0, per, most), count)
    const n = seen(place, first, count, 30, per, most)
    for (let i = 0; i < count; i++) assert.equal(i < n, place[(first + i) * 4 + 3] > 30 / per)
    assert.equal(seen(place, first, count, most, per, most), 0)
  }
})

test('the noise the ground is mixed with covers 0 to 1 evenly, so a threshold is a share of the land', () => {
  const tile = noiseTile()
  for (let c = 0; c < 4; c++) {
    let below = 0
    for (let i = c; i < tile.length; i += 4) if (tile[i] < 64) below++
    assert.ok(Math.abs(below / (tile.length / 4) - 0.25) < 0.02, `channel ${c}: ${below}`)
  }
})

/** One of the island's maps (world/wb/island_map.py _png: RGBA, each row the difference from the one above). */
function map(file: string) {
  const b = readFileSync(path(file))
  const w = b.readUInt32BE(16)
  const h = b.readUInt32BE(20)
  const parts: Buffer[] = []
  for (let at = 8; at < b.length; at += 12 + b.readUInt32BE(at)) {
    if (b.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(b.subarray(at + 8, at + 8 + b.readUInt32BE(at)))
  }
  const raw = inflateSync(Buffer.concat(parts))
  const px = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) {
    assert.equal(raw[y * (w * 4 + 1)], 2)
    for (let x = 0; x < w * 4; x++) px[y * w * 4 + x] = raw[y * (w * 4 + 1) + 1 + x] + (y ? px[(y - 1) * w * 4 + x] : 0)
  }
  return { w, h, px }
}

test('no grass grows on a road or a pad, and a good share of the land has some', () => {
  const { w, h, px } = map('island.png')
  // Rows from the north, pixel centres on height.bin's points (-620 to 620 m, 1 m).
  const grass = (x: number, y: number) => px[(Math.round(620 - y) * w + Math.round(x + 620)) * 4 + 1]
  const roads = JSON.parse(readFileSync(path('roads.json'), 'utf8')).roads as { name: string; points: number[][] }[]
  let checked = 0
  for (const road of Object.values(roads)) {
    for (let i = 0; i < road.points.length - 1; i++) {
      const [x, y, , width] = road.points[i]
      const [x1, y1] = road.points[i + 1]
      const l = Math.hypot(x1 - x, y1 - y) || 1
      for (const side of [-0.5, -0.25, 0, 0.25, 0.5]) {
        assert.equal(grass(x - ((y1 - y) / l) * width * side, y + ((x1 - x) / l) * width * side), 0, `${road.name} ${i}`)
        checked++
      }
    }
  }
  assert.ok(checked > 30_000)
  for (let x = -28; x <= 28; x += 2) for (let y = -78; y <= -42; y += 2) assert.equal(grass(x, y), 0, 'the yard')
  for (let r = 0; r < 45; r += 3) for (let a = 0; a < 6.28; a += 0.2) assert.equal(grass(300 + r * Math.cos(a), -285 + r * Math.sin(a)), 0, 'the skid pad')
  const cover = map('cover.png')
  let grown = 0
  for (let y = 0; y < cover.h; y++) for (let x = 0; x < cover.w; x++) grown += Number(cover.px[(y * cover.w + x) * 4] > 10 && px[(y * 2 * w + x * 2) * 4 + 1] > 60)
  assert.ok(grown * 4 > 400_000, `${grown * 4} m² of grass`)
  assert.equal(h, w)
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

test('every placement has its offset to the drawn ground at the coarser terrain levels, most of them small', () => {
  const { file, step_m, levels } = manifest.scatter.ground as { file: string; step_m: number; levels: number }
  const b = readFileSync(path(file))
  const offsets = new Int8Array(b.buffer, b.byteOffset, b.length)
  const count = Object.values(scatter.kinds as Record<string, { placements: number[][] }>).reduce((n, k) => n + k.placements.length, 0)
  assert.equal(offsets.length, count * levels)
  const standing = { offsets, step: step_m, levels }
  let close = 0
  for (let i = 0; i < count; i++) {
    assert.equal(standOff(standing, i, 0), 0, 'the finest level is the ground itself')
    if (Math.abs(standOff(standing, i, 1)) < 0.3) close++
    assert.equal(standOff(standing, i, 4), standOff(standing, i, 3), 'past the last level written, the last one')
  }
  assert.ok(close > count * 0.85, `${close} of ${count} within 0.3 m at the second level`)
})
