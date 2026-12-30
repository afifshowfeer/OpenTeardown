/** What the built site's offline copy holds (pwa.ts), and what the host and the README say about its files. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { offlineCopy, workerScript } from '../pwa.ts'

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8')

/** One of each kind of file a build has, with the sources the bundler names. */
const BUILT: Record<string, string[]> = {
  'index.html': [],
  'car/brakes/index.html': [],
  'manifest.webmanifest': [],
  'og-image.jpg': [],
  'robots.txt': [],
  'sitemap.xml': [],
  'icons/icon.svg': [],
  'draco/draco_decoder.js': [],
  'draco/draco_decoder.wasm': [],
  'assets/index-1.js': ['apps/explorer/src/main.tsx', 'models/vehicles/car/src/index.ts', 'models/vehicles/truck/src/index.ts'],
  'assets/index-1.js.map': [],
  'assets/index-1.css': ['packages/core/src/styles.css'],
  'assets/three-1.js': ['node_modules/three/build/three.module.js', 'node_modules/three/examples/jsm/libs/ktx-parse.module.js'],
  'assets/terrain-1.js': ['packages/drive/src/world/terrain.ts'],
  'assets/carWorker-1.js': [],
  'assets/World-1.js': ['models/vehicles/car/src/scene/World.tsx', 'packages/drive/src/world/lengths.ts'],
  'assets/TruckWorld-1.js': ['models/vehicles/truck/src/scene/TruckWorld.tsx', 'packages/drive/src/world/lengths.ts'],
  'assets/model-1.glb': ['models/vehicles/car/model.glb'],
  'assets/model-2.glb': ['models/vehicles/truck/model.glb'],
  'assets/starter-1.wav': ['models/vehicles/car/src/audio/starter.wav'],
  'assets/leather-1.ktx2': ['models/vehicles/car/src/textures/leather.ktx2'],
  'assets/cover-1.webp': ['packages/drive/src/ui/cover.webp'],
  'assets/draco_decoder-1.wasm': ['node_modules/three/examples/jsm/libs/draco/draco_decoder.wasm'],
  'worlds/isle/world.1a2b3c4d.json': [],
}
const copy = offlineCopy([...Object.keys(BUILT), 'sw.js'], (file) => BUILT[file] ?? [], 'models/vehicles/car')

test('offline copy: the page, all scripts the first model may use, its files, the decoders and the icons are needed', () => {
  assert.deepEqual(copy.needed, ['assets/World-1.js', 'assets/carWorker-1.js', 'assets/index-1.css', 'assets/index-1.js', 'assets/model-1.glb',
    'assets/terrain-1.js', 'assets/three-1.js', 'draco/draco_decoder.wasm', 'icons/icon.svg', './', 'manifest.webmanifest'])
})

test('offline copy: the other models and the sounds come later', () => {
  assert.deepEqual(copy.later, ['assets/TruckWorld-1.js', 'assets/model-2.glb', 'assets/starter-1.wav'])
})

test('offline copy: textures in two sizes, pictures, the island and the decoders hardly anyone needs are stored when used', () => {
  assert.deepEqual(copy.used, ['assets/cover-1.webp', 'assets/draco_decoder-1.wasm', 'assets/leather-1.ktx2', 'draco/draco_decoder.js', 'og-image.jpg',
    'worlds/isle/world.1a2b3c4d.json'])
})

test('offline copy: the worker gets the version and the three lists', () => {
  const script = workerScript('abc', copy)
  assert.ok(!/__[A-Z]+__/.test(script), 'every blank is filled in')
  assert.ok(script.includes("const VERSION = \"abc\""))
  for (const [name, list] of Object.entries(copy)) assert.ok(script.includes(`const ${name.toUpperCase()} = ${JSON.stringify(list)}`), name)
})

test('offline copy: the start page has the plain <head> after which the worker says where its files are', () => {
  assert.equal(read('apps/explorer/index.html').split('<head>').length, 2)
})

test('host: files with a hash in their name are kept for good, all others are checked', () => {
  const { headers } = JSON.parse(read('vercel.json')) as { headers: { source: string; headers: { key: string; value: string }[] }[] }
  const kept = (path: string) => headers.some((h) => new RegExp(`^${h.source}$`).test(path) && h.headers.some(({ value }) => value.includes('immutable')))
  for (const path of ['/assets/index-1.js', '/worlds/aster-a1/terrain/fine_3_4.1a2b3c4d.glb']) assert.ok(kept(path), path)
  for (const path of ['/', '/sw.js', '/index.html', '/manifest.webmanifest', '/draco/draco_decoder.wasm', '/basis/basis_transcoder.js', '/icons/icon.svg']) assert.ok(!kept(path), path)
})

test("README: the island's size is about what its files come to", () => {
  const { files } = JSON.parse(read('models/vehicles/aster-a1/world/export/world.json')) as { files: Record<string, number> }
  const megabytes = Object.values(files).reduce((sum, bytes) => sum + bytes, 0) / 1e6
  const said = Number(read('README.md').match(/island[^.]*?about (\d+) MB/s)?.[1])
  assert.ok(Math.abs(said - megabytes) < 0.1 * megabytes, `README: ${said} MB, its files: ${megabytes.toFixed(1)} MB`)
})
